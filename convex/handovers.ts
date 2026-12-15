import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { appError, assertClassPermission, classRole, getViewer, writeAudit } from './lib/authz';
import { nowIso } from './lib/defaults';
import type { MutationCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';

const disposition = v.union(v.literal('subject_teacher'), v.literal('viewer'), v.literal('revoke'));

const FULL = { view: true, enterMarks: true, edit: true, finalize: true };
const SUBJECT = { view: true, enterMarks: true, edit: false, finalize: false };
const READ_ONLY = { view: true, enterMarks: false, edit: false, finalize: false };

async function requireClassTeacher(
  ctx: MutationCtx,
  userId: Id<'users'>,
  classId: Id<'classes'>,
): Promise<Doc<'classMemberships'>> {
  const { membership } = await assertClassPermission(ctx, userId, classId, 'view');
  if (classRole(membership.role) !== 'class_teacher') {
    appError('FORBIDDEN', 'Only the Class Teacher can do this.');
  }
  return membership;
}

/** Pending and past handovers for one class, for its members. */
export const listForClass = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const rows = await ctx.db
      .query('classTeacherHandovers')
      .withIndex('by_classId', (q) => q.eq('classId', args.classId))
      .collect();
    const result = [];
    for (const row of rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
      const from = await ctx.db.get(row.fromUserId);
      const to = await ctx.db.get(row.toUserId);
      result.push({
        ...row,
        fromName: from?.name ?? 'Teacher',
        fromEmail: from?.email ?? '',
        toName: to?.name ?? 'Teacher',
        toEmail: to?.email ?? '',
        canCancel: row.status === 'pending' && row.fromUserId === user._id,
        canAccept: row.status === 'pending' && row.toUserId === user._id,
      });
    }
    return result;
  },
});

/** Handovers proposed to the signed-in teacher, across classes. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    const rows = await ctx.db
      .query('classTeacherHandovers')
      .withIndex('by_toUserId_status', (q) => q.eq('toUserId', user._id).eq('status', 'pending'))
      .collect();
    const result = [];
    for (const row of rows) {
      const cls = await ctx.db.get(row.classId);
      const from = await ctx.db.get(row.fromUserId);
      result.push({
        ...row,
        className: cls?.name ?? 'Class',
        fromName: from?.name ?? 'Teacher',
      });
    }
    return result;
  },
});

/**
 * Starts a handover. Authority does not move until the receiving teacher
 * accepts it.
 */
export const initiate = mutation({
  args: {
    classId: v.id('classes'),
    toEmail: v.string(),
    previousTeacherDisposition: disposition,
    retainedSubjectClientIds: v.optional(v.array(v.string())),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await requireClassTeacher(ctx, user._id, args.classId);
    const email = args.toEmail.trim().toLowerCase();
    if (!email.includes('@')) appError('VALIDATION', 'Enter a valid email address.');
    const target = (await ctx.db.query('users').collect()).find(
      (candidate) => candidate.email?.toLowerCase() === email,
    );
    if (!target) {
      appError(
        'NOT_FOUND',
        'That teacher has not signed in to MaSBA yet. Ask them to sign in once, then try again.',
      );
    }
    if (target._id === user._id) appError('VALIDATION', 'You are already the Class Teacher.');

    const existing = (
      await ctx.db
        .query('classTeacherHandovers')
        .withIndex('by_classId', (q) => q.eq('classId', args.classId))
        .collect()
    ).filter((row) => row.status === 'pending');
    const now = nowIso();
    for (const row of existing) {
      await ctx.db.patch(row._id, { status: 'superseded', updatedAt: now });
    }

    const retained: Id<'subjects'>[] = [];
    if (args.previousTeacherDisposition === 'subject_teacher') {
      const subjects = await ctx.db
        .query('subjects')
        .withIndex('by_classId', (q) => q.eq('classId', args.classId))
        .collect();
      for (const clientId of args.retainedSubjectClientIds ?? []) {
        const subject = subjects.find((row) => row.clientId === clientId);
        if (subject) retained.push(subject._id);
      }
    }

    const id = await ctx.db.insert('classTeacherHandovers', {
      classId: args.classId,
      fromUserId: user._id,
      toUserId: target._id,
      status: 'pending',
      previousTeacherDisposition: args.previousTeacherDisposition,
      retainedSubjectIds: retained,
      note: args.note?.trim().slice(0, 1000),
      initiatedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      classId: args.classId,
      actorUserId: user._id,
      action: 'class_teacher.handover.initiate',
      entityType: 'handover',
      entityId: id,
      summary: `Proposed a Class Teacher handover to ${email}. Authority is unchanged until accepted.`,
    });
    return id;
  },
});

export const cancel = mutation({
  args: { handoverId: v.id('classTeacherHandovers') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const row = await ctx.db.get(args.handoverId);
    if (!row) appError('NOT_FOUND', 'Handover not found.');
    if (row.fromUserId !== user._id)
      appError('FORBIDDEN', 'Only the initiating teacher can cancel.');
    if (row.status !== 'pending') appError('VALIDATION', 'This handover is no longer pending.');
    const now = nowIso();
    await ctx.db.patch(row._id, { status: 'cancelled', cancelledAt: now, updatedAt: now });
    await writeAudit(ctx, {
      classId: row.classId,
      actorUserId: user._id,
      action: 'class_teacher.handover.cancel',
      entityType: 'handover',
      entityId: row._id,
      summary: 'Cancelled a pending Class Teacher handover.',
    });
    return null;
  },
});

/** The receiving teacher accepts. This is the only way authority changes. */
export const accept = mutation({
  args: { handoverId: v.id('classTeacherHandovers') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const row = await ctx.db.get(args.handoverId);
    if (!row) appError('NOT_FOUND', 'Handover not found.');
    if (row.toUserId !== user._id) appError('FORBIDDEN', 'This handover is for another teacher.');
    if (row.status === 'accepted') return row.classId;
    if (row.status !== 'pending') appError('VALIDATION', 'This handover is no longer pending.');

    const cls = await ctx.db.get(row.classId);
    if (!cls) appError('NOT_FOUND', 'Class not found.');
    const fromMembership = await ctx.db
      .query('classMemberships')
      .withIndex('by_classId_userId', (q) =>
        q.eq('classId', row.classId).eq('userId', row.fromUserId),
      )
      .unique();
    if (
      !fromMembership ||
      fromMembership.status !== 'active' ||
      classRole(fromMembership.role) !== 'class_teacher'
    ) {
      // Someone else already took over: do not guess, mark this stale.
      await ctx.db.patch(row._id, { status: 'superseded', updatedAt: nowIso() });
      appError('CONFLICT', 'The Class Teacher changed since this handover was proposed.');
    }

    const now = nowIso();
    const toMembership = await ctx.db
      .query('classMemberships')
      .withIndex('by_classId_userId', (q) => q.eq('classId', row.classId).eq('userId', user._id))
      .unique();
    if (!toMembership) {
      await ctx.db.insert('classMemberships', {
        classId: row.classId,
        userId: user._id,
        role: 'class_teacher',
        permissions: FULL,
        status: 'active',
        acceptedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    } else {
      await ctx.db.patch(toMembership._id, {
        role: 'class_teacher',
        permissions: FULL,
        status: 'active',
        acceptedAt: toMembership.acceptedAt ?? now,
        updatedAt: now,
      });
    }

    if (row.previousTeacherDisposition === 'revoke') {
      await ctx.db.patch(fromMembership._id, {
        status: 'revoked',
        permissions: { view: false, enterMarks: false, edit: false, finalize: false },
        updatedAt: now,
      });
    } else if (row.previousTeacherDisposition === 'viewer') {
      await ctx.db.patch(fromMembership._id, {
        role: 'viewer',
        permissions: READ_ONLY,
        updatedAt: now,
      });
    } else {
      await ctx.db.patch(fromMembership._id, {
        role: 'subject_teacher',
        permissions: SUBJECT,
        updatedAt: now,
      });
    }

    const assignments = await ctx.db
      .query('teachingAssignments')
      .withIndex('by_classId', (q) => q.eq('classId', row.classId))
      .collect();
    const retained = new Set(row.retainedSubjectIds);
    for (const assignment of assignments) {
      if (assignment.userId !== row.fromUserId) continue;
      if (
        row.previousTeacherDisposition === 'subject_teacher' &&
        retained.has(assignment.subjectId)
      ) {
        continue;
      }
      await ctx.db.delete(assignment._id);
    }

    // Safety net for legacy data: exactly one active Class Teacher.
    const all = await ctx.db
      .query('classMemberships')
      .withIndex('by_classId_userId', (q) => q.eq('classId', row.classId))
      .collect();
    for (const membership of all) {
      if (membership.userId === user._id) continue;
      if (membership.status === 'active' && classRole(membership.role) === 'class_teacher') {
        await ctx.db.patch(membership._id, {
          role: 'subject_teacher',
          permissions: SUBJECT,
          updatedAt: now,
        });
      }
    }

    await ctx.db.patch(row._id, { status: 'accepted', acceptedAt: now, updatedAt: now });
    await writeAudit(ctx, {
      classId: row.classId,
      actorUserId: user._id,
      action: 'class_teacher.handover.accept',
      entityType: 'handover',
      entityId: row._id,
      summary: `Class Teacher responsibility transferred from ${row.fromUserId} to ${user._id}. Previous teacher: ${row.previousTeacherDisposition}.`,
    });
    return row.classId;
  },
});
