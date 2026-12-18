/**
 * Incremental collaboration operations.
 *
 * This module is the shared-editing path. It never replaces a workspace
 * snapshot: each operation touches one record, is idempotent by operation ID,
 * checks the value the caller last saw, re-authorises the caller at apply time,
 * and leaves an audit record. Old offline operations are therefore rejected if
 * an assignment or membership was revoked while the device was offline.
 */
import { v, type Infer } from 'convex/values';
import { mutation, query } from './_generated/server';
import {
  assertClassPermission,
  assertSubjectPermission,
  classRole,
  getViewer,
  writeAudit,
} from './lib/authz';
import { nowIso } from './lib/defaults';
import { computeSubjectResults, recomputeClassResults, validateMarkValue } from './lib/assessment';
import { assertNotFinalized } from './marks';
import { isBasicOneToNine, isOwopSubjectName, subjectsForOverall } from './lib/owop';
import {
  cleanAdmissionNumber,
  normalizeAdmissionNumber,
  syncLearnerAdmissionNumber,
  validateAdmissionNumberFormat,
} from './lib/admissionNumbers';
import type { MutationCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';

const opBase = {
  operationId: v.string(),
  // Clients only know the workspace client ID for a class, never the Convex
  // document ID. The server resolves it (and authorises against the resolved
  // class) at apply time.
  classId: v.string(),
};
const submissionState = v.union(
  v.literal('draft'),
  v.literal('reviewed'),
  v.literal('submitted'),
  v.literal('finalized'),
);

const markOp = v.object({
  ...opBase,
  entityType: v.literal('mark'),
  entityId: v.string(),
  action: v.literal('upsert'),
  subjectClientId: v.string(),
  learnerClientId: v.string(),
  componentClientId: v.string(),
  value: v.union(v.number(), v.null()),
  baseValue: v.union(v.number(), v.null()),
});
const learnerOp = v.object({
  ...opBase,
  entityType: v.literal('learner'),
  entityId: v.string(),
  action: v.union(v.literal('update'), v.literal('transfer'), v.literal('remove')),
  learnerClientId: v.string(),
  fullName: v.optional(v.string()),
  gender: v.optional(v.union(v.literal('boy'), v.literal('girl'), v.literal('unspecified'))),
  admissionNumber: v.optional(v.string()),
  baseAdmissionNumber: v.optional(v.union(v.string(), v.null())),
  status: v.optional(v.union(v.literal('active'), v.literal('inactive'), v.literal('transferred'))),
  masterId: v.optional(v.string()),
  baseName: v.string(),
  note: v.optional(v.string()),
});
const submissionOp = v.object({
  ...opBase,
  entityType: v.literal('subjectSubmission'),
  entityId: v.string(),
  action: v.union(v.literal('review'), v.literal('submit')),
  subjectClientId: v.string(),
  baseState: submissionState,
  note: v.optional(v.string()),
});
const collabOp = v.union(markOp, learnerOp, submissionOp);
type CollabOp = Infer<typeof collabOp>;

type Outcome = {
  status: 'applied' | 'conflict' | 'rejected';
  serverRevision: number;
  changed: boolean;
  message?: string;
  currentValue?: number | null;
};

function opResult(op: CollabOp, outcome: Outcome, duplicate = false) {
  return {
    operationId: op.operationId,
    entityType: op.entityType,
    entityId: op.entityId,
    status: duplicate ? 'duplicate' : outcome.status,
    serverRevision: outcome.serverRevision,
    changed: outcome.changed && !duplicate,
    ...(outcome.message ? { message: outcome.message } : {}),
    ...(outcome.currentValue !== undefined ? { currentValue: outcome.currentValue } : {}),
  };
}

function requireText(value: string, label: string, max = 200): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) throw new Error(`${label} is invalid.`);
  return trimmed;
}

/**
 * Resolves a client class ID to its Convex document for this user: classes
 * they own first, then classes they are a member of. Returns null when the
 * class is unknown or inaccessible, so the operation is rejected per-record
 * instead of failing the whole batch.
 */
async function resolveClass(
  ctx: MutationCtx,
  userId: Id<'users'>,
  classClientId: string,
): Promise<Doc<'classes'> | null> {
  // Direct document ID (older/internal callers that already hold it).
  try {
    const direct = await ctx.db.get(classClientId as Id<'classes'>);
    if (direct) {
      if (direct.ownerUserId === userId) return direct;
      const memberships = await ctx.db
        .query('classMemberships')
        .withIndex('by_userId', (q) => q.eq('userId', userId))
        .collect();
      if (memberships.some((row) => row.classId === direct._id)) return direct;
    }
  } catch {
    // Not a document ID; fall through to client-ID resolution.
  }
  const owned = await ctx.db
    .query('classes')
    .withIndex('by_ownerUserId_clientId', (q) =>
      q.eq('ownerUserId', userId).eq('clientId', classClientId),
    )
    .unique();
  if (owned) return owned;
  const memberships = await ctx.db
    .query('classMemberships')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .collect();
  for (const membership of memberships) {
    const cls = await ctx.db.get(membership.classId);
    if (cls && cls.clientId === classClientId) return cls;
  }
  return null;
}

async function findSubject(
  ctx: MutationCtx,
  classId: Id<'classes'>,
  clientId: string,
): Promise<Doc<'subjects'>> {
  const subject = await ctx.db
    .query('subjects')
    .withIndex('by_classId_clientId', (q) =>
      q.eq('classId', classId).eq('clientId', requireText(clientId, 'Subject ID')),
    )
    .unique();
  if (!subject) throw new Error('Subject is not in this class.');
  return subject;
}

async function findLearner(
  ctx: MutationCtx,
  classId: Id<'classes'>,
  clientId: string,
): Promise<Doc<'learners'>> {
  const learner = await ctx.db
    .query('learners')
    .withIndex('by_classId_clientId', (q) =>
      q.eq('classId', classId).eq('clientId', requireText(clientId, 'Learner ID')),
    )
    .unique();
  if (!learner) throw new Error('Learner is not in this class.');
  return learner;
}

async function applyMark(
  ctx: MutationCtx,
  userId: Id<'users'>,
  op: Infer<typeof markOp>,
  classDocId: Id<'classes'>,
): Promise<{ outcome: Outcome; subject: Doc<'subjects'> }> {
  const subject = await findSubject(ctx, classDocId, op.subjectClientId);
  const classDoc = await ctx.db.get(classDocId);
  if (classDoc && isBasicOneToNine(classDoc.level) && isOwopSubjectName(subject.name)) {
    throw new Error('Our World Our People (OWOP) is not assessed in Basic 1-9.');
  }
  await assertSubjectPermission(ctx, userId, subject._id, 'enterMarks');
  const learner = await findLearner(ctx, classDocId, op.learnerClientId);
  const scheme = await ctx.db.get(subject.schemeId);
  if (!scheme) throw new Error('Assessment scheme not found.');
  const component = await ctx.db
    .query('assessmentComponents')
    .withIndex('by_schemeId_clientId', (q) =>
      q
        .eq('schemeId', scheme._id)
        .eq('clientId', requireText(op.componentClientId, 'Component ID')),
    )
    .unique();
  if (!component) throw new Error('Assessment component not found for this subject.');
  const problem = validateMarkValue(op.value, component.max);
  if (problem) throw new Error(`${component.name}: ${problem}`);

  const existingRows = await ctx.db
    .query('marks')
    .withIndex('by_subjectId_learnerId', (q) =>
      q.eq('subjectId', subject._id).eq('learnerId', learner._id),
    )
    .collect();
  const current = existingRows.find((row) => row.componentId === component._id);
  // Already-achieved values are an idempotent no-op, even when the caller's
  // base is stale (for example marks first delivered by a workspace snapshot
  // and later replayed as collaboration operations) or the subject has since
  // been finalized. No write happens on this path.
  if (current && current.value === op.value) {
    return {
      subject,
      outcome: { status: 'applied', serverRevision: current.revision, changed: false },
    };
  }
  await assertNotFinalized(ctx, subject.classId, subject._id);
  if (learner.status !== 'active') throw new Error('Learner is not active in this class.');
  if (current && current.value !== op.baseValue) {
    return {
      subject,
      outcome: {
        status: 'conflict',
        serverRevision: current.revision,
        changed: false,
        currentValue: current.value,
        message: `This mark changed on another device (current value ${current.value ?? 'blank'}, revision ${current.revision}).`,
      },
    };
  }
  const now = nowIso();
  if (current) {
    await ctx.db.patch(current._id, {
      value: op.value,
      enteredBy: userId,
      updatedAt: now,
      revision: current.revision + 1,
    });
    return {
      subject,
      outcome: { status: 'applied', serverRevision: current.revision + 1, changed: true },
    };
  }
  const id = await ctx.db.insert('marks', {
    classId: subject.classId,
    clientId: `${subject.clientId}::${learner.clientId}::${component.clientId}`,
    subjectId: subject._id,
    learnerId: learner._id,
    componentId: component._id,
    value: op.value,
    enteredBy: userId,
    createdAt: now,
    updatedAt: now,
    revision: 1,
  });
  return {
    subject,
    outcome: {
      status: 'applied',
      serverRevision: (await ctx.db.get(id))?.revision ?? 1,
      changed: true,
    },
  };
}

async function applyLearner(
  ctx: MutationCtx,
  userId: Id<'users'>,
  op: Infer<typeof learnerOp>,
  classDocId: Id<'classes'>,
): Promise<Outcome> {
  const { membership } = await assertClassPermission(ctx, userId, classDocId, 'edit');
  const learner = await findLearner(ctx, classDocId, op.learnerClientId);
  if (learner.fullName !== op.baseName) {
    return {
      status: 'conflict',
      serverRevision: learner.revision,
      changed: false,
      message: 'This learner record changed on another device. Review it before retrying.',
    };
  }
  if (
    op.baseAdmissionNumber !== undefined &&
    (learner.admissionNumber ?? null) !== op.baseAdmissionNumber
  ) {
    return {
      status: 'conflict',
      serverRevision: learner.revision,
      changed: false,
      message:
        'This learner admission number changed on another device. Review it before retrying.',
    };
  }
  if (
    (op.action === 'remove' || op.action === 'transfer') &&
    classRole(membership.role) !== 'class_teacher'
  ) {
    throw new Error('Only the Class Teacher can remove or transfer a learner.');
  }
  const patch: {
    fullName?: string;
    gender?: 'boy' | 'girl' | 'unspecified';
    status?: 'active' | 'inactive' | 'transferred';
    admissionNumber?: string;
    masterId?: string;
    admissionNumberNormalized?: string;
  } = {};
  if (op.fullName !== undefined) patch.fullName = requireText(op.fullName, 'Learner name', 160);
  if (op.gender !== undefined) patch.gender = op.gender;
  if (op.masterId !== undefined) patch.masterId = requireText(op.masterId, 'Learner ID', 200);
  if (op.admissionNumber !== undefined) {
    const formatIssue = validateAdmissionNumberFormat(op.admissionNumber);
    if (formatIssue) throw new Error(formatIssue);
    const cleaned = cleanAdmissionNumber(op.admissionNumber);
    patch.admissionNumber = cleaned;
    patch.admissionNumberNormalized = normalizeAdmissionNumber(cleaned);
  }
  if (op.action === 'transfer') patch.status = 'transferred';
  if (op.action === 'remove') patch.status = 'inactive';
  if (op.status !== undefined) patch.status = op.status;
  await ctx.db.patch(learner._id, {
    ...patch,
    updatedAt: nowIso(),
    revision: learner.revision + 1,
  });
  if (op.admissionNumber !== undefined) {
    const cls = await ctx.db.get(classDocId);
    if (!cls) throw new Error('Class not found.');
    await syncLearnerAdmissionNumber(ctx, {
      ownerUserId: cls.ownerUserId,
      classId: cls._id,
      learnerId: learner._id,
      masterId: patch.masterId ?? learner.masterId,
      admissionNumber: patch.admissionNumber as string,
    });
  }
  return { status: 'applied', serverRevision: learner.revision + 1, changed: true };
}

async function applySubmission(
  ctx: MutationCtx,
  userId: Id<'users'>,
  op: Infer<typeof submissionOp>,
  classDocId: Id<'classes'>,
): Promise<Outcome> {
  const subject = await findSubject(ctx, classDocId, op.subjectClientId);
  // Submitting a subject is the assigned teacher's own step, not a finalization.
  // Finalizing subject or overall results stays a separate, audited action.
  await assertSubjectPermission(ctx, userId, subject._id, 'enterMarks');
  const existing = await ctx.db
    .query('subjectSubmissions')
    .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
    .unique();
  const baseState = existing?.state ?? 'draft';
  if (baseState !== op.baseState) {
    return {
      status: 'conflict',
      serverRevision: existing?.revision ?? 0,
      changed: false,
      message: `Subject submission is now ${baseState}. Refresh before retrying.`,
    };
  }
  if (op.action === 'submit') {
    const results = await computeSubjectResults(ctx, subject);
    if (results.length === 0 || results.some((row) => !row.complete)) {
      throw new Error('Every required mark must be present before submitting this subject.');
    }
  }
  const now = nowIso();
  const data = {
    classId: subject.classId,
    subjectId: subject._id,
    state: op.action === 'submit' ? ('submitted' as const) : ('reviewed' as const),
    ...(op.action === 'submit'
      ? { submittedBy: userId, submittedAt: now }
      : { reviewedBy: userId, ...(op.note ? { note: op.note.slice(0, 1000) } : {}) }),
    revision: (existing?.revision ?? 0) + 1,
    updatedAt: now,
  };
  if (existing) await ctx.db.patch(existing._id, data);
  else await ctx.db.insert('subjectSubmissions', { ...data, createdAt: now });
  return { status: 'applied', serverRevision: data.revision, changed: true };
}

async function recordOperation(
  ctx: MutationCtx,
  userId: Id<'users'>,
  op: CollabOp,
  outcome: Outcome,
  error?: string,
): Promise<void> {
  await ctx.db.insert('syncOperations', {
    userId,
    operationId: requireText(op.operationId, 'Operation ID', 200),
    entityType: op.entityType,
    entityId: op.entityId.slice(0, 200),
    action: op.action,
    baseRevision: 0,
    changesJson: JSON.stringify(op).slice(0, 8000),
    status: outcome.status,
    serverRevision: outcome.serverRevision,
    ...(error ? { error: error.slice(0, 500) } : {}),
    appliedAt: nowIso(),
  });
}

/** Applies a batch of single-record operations. One bad operation never hides another. */
export const applyOperations = mutation({
  args: { operations: v.array(collabOp) },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    if (args.operations.length === 0 || args.operations.length > 500) {
      throw new Error('Between 1 and 500 operations are required.');
    }
    const results = [];
    const touchedClasses = new Set<Id<'classes'>>();
    for (const op of args.operations) {
      requireText(op.operationId, 'Operation ID', 200);
      requireText(op.entityId, 'Entity ID', 200);
      const duplicate = await ctx.db
        .query('syncOperations')
        .withIndex('by_userId_operationId', (q) =>
          q.eq('userId', user._id).eq('operationId', op.operationId),
        )
        .unique();
      if (duplicate) {
        results.push(
          opResult(
            op,
            {
              status: 'rejected',
              serverRevision: duplicate.serverRevision,
              changed: false,
            },
            true,
          ),
        );
        continue;
      }
      let outcome: Outcome;
      let error: string | undefined;
      const resolvedClass = await resolveClass(ctx, user._id, op.classId);
      if (!resolvedClass) {
        outcome = {
          status: 'rejected',
          serverRevision: 0,
          changed: false,
          message:
            'This class is not accessible to your account. The change is kept on this device for review.',
        };
        await recordOperation(ctx, user._id, op, outcome, outcome.message);
        results.push(opResult(op, outcome));
        continue;
      }
      try {
        if (op.entityType === 'mark') {
          const applied = await applyMark(ctx, user._id, op, resolvedClass._id);
          outcome = applied.outcome;
          if (applied.outcome.changed) touchedClasses.add(applied.subject.classId);
        } else if (op.entityType === 'learner') {
          outcome = await applyLearner(ctx, user._id, op, resolvedClass._id);
          if (outcome.changed) touchedClasses.add(resolvedClass._id);
        } else {
          outcome = await applySubmission(ctx, user._id, op, resolvedClass._id);
          if (outcome.changed) touchedClasses.add(resolvedClass._id);
        }
        if (outcome.status === 'applied' && outcome.changed) {
          await writeAudit(ctx, {
            classId: resolvedClass._id,
            actorUserId: user._id,
            action: `collab.${op.entityType}.${op.action}`,
            entityType: op.entityType,
            entityId: op.entityId.slice(0, 200),
            summary: `Applied ${op.entityType} operation ${op.operationId}.`,
            operationId: op.operationId,
          });
        }
      } catch (caught) {
        error = caught instanceof Error ? caught.message : 'Operation rejected.';
        outcome = { status: 'rejected', serverRevision: 0, changed: false, message: error };
      }
      await recordOperation(ctx, user._id, op, outcome, error);
      results.push(opResult(op, outcome));
    }
    for (const classId of touchedClasses) await recomputeClassResults(ctx, classId);
    // Any accepted single-record change makes earlier whole-workspace
    // snapshots stale. Advancing each affected teacher's workspace revision
    // makes a later push with an older baseRevision fail as CONFLICT instead
    // of overwriting newer collaboration changes.
    if (touchedClasses.size > 0) {
      const affectedUsers = new Set<Id<'users'>>([user._id]);
      for (const classId of touchedClasses) {
        const memberships = (await ctx.db.query('classMemberships').collect()).filter(
          (membership) => membership.classId === classId,
        );
        for (const membership of memberships) {
          if (membership.status === 'active') affectedUsers.add(membership.userId);
        }
      }
      for (const affected of affectedUsers) {
        const metas = await ctx.db
          .query('syncMetadata')
          .withIndex('by_userId_clientId', (q) => q.eq('userId', affected))
          .collect();
        for (const meta of metas) {
          await ctx.db.patch(meta._id, {
            serverRevision: meta.serverRevision + 1,
            updatedAt: nowIso(),
          });
        }
      }
    }
    return results;
  },
});

/** Classes the signed-in teacher can access, including shared classes. */
export const classesForMe = query({
  args: {},
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    const memberships = await ctx.db
      .query('classMemberships')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .collect();
    const rows = [];
    for (const membership of memberships) {
      if (membership.status !== 'active') continue;
      const cls = await ctx.db.get(membership.classId);
      if (!cls) continue;
      const term = await ctx.db.get(cls.termId);
      rows.push({
        classId: cls._id,
        clientId: cls.clientId,
        name: cls.name,
        level: cls.level,
        owopEnabled: cls.owopEnabled ?? false,
        termName: term?.name ?? '',
        role: membership.role,
        permissions: membership.permissions,
        revision: cls.revision,
        updatedAt: cls.updatedAt,
      });
    }
    return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
});

/** Class-teacher consolidation: required subjects, teachers and completion. */
export const classProgress = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const learners = (
      await ctx.db
        .query('learners')
        .withIndex('by_classId', (q) => q.eq('classId', args.classId))
        .collect()
    ).filter((learner) => learner.status === 'active');
    const cls = await ctx.db.get(args.classId);
    const subjects = subjectsForOverall(
      cls,
      await ctx.db
        .query('subjects')
        .withIndex('by_classId', (q) => q.eq('classId', args.classId))
        .collect(),
    );
    const assignments = await ctx.db
      .query('teachingAssignments')
      .withIndex('by_classId', (q) => q.eq('classId', args.classId))
      .collect();
    const submissions = await ctx.db
      .query('subjectSubmissions')
      .withIndex('by_classId', (q) => q.eq('classId', args.classId))
      .collect();
    const finalizations = await ctx.db
      .query('finalizations')
      .withIndex('by_classId_scope', (q) => q.eq('classId', args.classId))
      .collect();
    const rows = [];
    for (const subject of subjects) {
      const scheme = await ctx.db.get(subject.schemeId);
      const components = scheme
        ? await ctx.db
            .query('assessmentComponents')
            .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
            .collect()
        : [];
      const marks = await ctx.db
        .query('marks')
        .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
        .collect();
      const results = await ctx.db
        .query('subjectResults')
        .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
        .collect();
      const teacherIds = assignments
        .filter((assignment) => assignment.subjectId === subject._id)
        .map((assignment) => assignment.userId);
      const teachers = [];
      for (const teacherId of teacherIds) {
        const teacher = await ctx.db.get(teacherId);
        teachers.push({
          userId: teacherId,
          name: teacher?.name ?? 'Teacher',
          canEnterMarks:
            assignments.find(
              (assignment) =>
                assignment.subjectId === subject._id && assignment.userId === teacherId,
            )?.canEnterMarks ?? false,
        });
      }
      const submission = submissions.find((row) => row.subjectId === subject._id);
      const completedLearners = results.filter((row) => row.complete).length;
      const expected = learners.length * components.length;
      rows.push({
        subjectId: subject._id,
        clientId: subject.clientId,
        name: subject.name,
        code: subject.code,
        includeInOverall: subject.includeInOverall,
        teachers,
        learnerCount: learners.length,
        componentCount: components.length,
        marksEntered: marks.length,
        expectedMarks: expected,
        completedLearners,
        completionPercentage:
          learners.length === 0 ? 0 : Math.round((completedLearners / learners.length) * 100),
        state: submission?.state ?? 'draft',
        submittedAt: submission?.submittedAt ?? null,
        submittedByName: submission
          ? ((await ctx.db.get(submission.submittedBy ?? user._id))?.name ?? 'Teacher')
          : null,
        lastUpdate: marks.reduce(
          (latest, mark) => (mark.updatedAt > latest ? mark.updatedAt : latest),
          '',
        ),
        outstandingCorrections: results.filter((row) => !row.complete && row.total !== null).length,
        finalized: finalizations.some(
          (row) =>
            row.scope === 'subject' &&
            row.subjectId === subject._id &&
            row.reopenedAt === undefined,
        ),
      });
    }
    const overall = finalizations.find(
      (row) => row.scope === 'overall' && row.reopenedAt === undefined,
    );
    return {
      classId: args.classId,
      learnerCount: learners.length,
      subjects: rows,
      overallFinalized: Boolean(overall),
    };
  },
});

/** Owner action: stop a member writing, including queued offline operations. */
export const revokeMembership = mutation({
  args: { classId: v.id('classes'), userId: v.id('users') },
  handler: async (ctx, args) => {
    const actor = await getViewer(ctx);
    const { membership } = await assertClassPermission(ctx, actor._id, args.classId, 'finalize');
    if (classRole(membership.role) !== 'class_teacher')
      throw new Error('Only the Class Teacher can revoke access.');
    if (args.userId === actor._id)
      throw new Error('The Class Teacher cannot revoke their own access.');
    const target = await ctx.db
      .query('classMemberships')
      .withIndex('by_classId_userId', (q) =>
        q.eq('classId', args.classId).eq('userId', args.userId),
      )
      .unique();
    if (!target) throw new Error('Membership not found.');
    await ctx.db.patch(target._id, {
      status: 'revoked',
      permissions: { view: false, enterMarks: false, edit: false, finalize: false },
      updatedAt: nowIso(),
    });
    const assignments = await ctx.db
      .query('teachingAssignments')
      .withIndex('by_classId', (q) => q.eq('classId', args.classId))
      .collect();
    for (const assignment of assignments) {
      if (assignment.userId === args.userId) await ctx.db.delete(assignment._id);
    }
    await writeAudit(ctx, {
      classId: args.classId,
      actorUserId: actor._id,
      action: 'membership.revoke',
      entityType: 'membership',
      entityId: args.userId,
      summary: 'Revoked a teacher’s class access and subject assignments.',
    });
    return null;
  },
});
