import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { appError, assertSubjectPermission, getViewer, writeAudit } from './lib/authz';
import { isBasicOneToNine, isOwopSubjectName } from './lib/owop';
import { nowIso } from './lib/defaults';
import { recomputeClassResults, validateMarkValue } from './lib/assessment';
import type { MutationCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';

export async function assertNotFinalized(
  ctx: MutationCtx,
  classId: Id<'classes'>,
  subjectId: Id<'subjects'>,
) {
  const rows = await ctx.db
    .query('finalizations')
    .withIndex('by_classId_scope', (q) => q.eq('classId', classId))
    .collect();
  const overall = rows.find((row) => row.scope === 'overall' && !row.reopenedAt);
  if (overall) appError('LOCKED', 'Overall results are finalized. Reopen them first.');
  const subject = rows.find(
    (row) => row.scope === 'subject' && row.subjectId === subjectId && !row.reopenedAt,
  );
  if (subject) appError('LOCKED', 'Subject results are finalized. Reopen them first.');
}

interface MarkInput {
  learnerId: Id<'learners'>;
  componentId: Id<'assessmentComponents'>;
  value: number | null;
  baseRevision?: number;
}

async function applyMarks(
  ctx: MutationCtx,
  actorId: Id<'users'>,
  subject: Doc<'subjects'>,
  entries: MarkInput[],
) {
  if (entries.length === 0) return { changed: 0 };
  if (entries.length > 2000) appError('VALIDATION', 'Too many marks in one request.');
  const clsForPolicy = await ctx.db.get(subject.classId);
  if (clsForPolicy && isBasicOneToNine(clsForPolicy.level) && isOwopSubjectName(subject.name)) {
    appError('VALIDATION', 'Our World Our People (OWOP) is not assessed in Basic 1-9.');
  }
  await assertNotFinalized(ctx, subject.classId, subject._id);
  const scheme = await ctx.db.get(subject.schemeId);
  if (!scheme) appError('NOT_FOUND', 'Assessment scheme not found.');
  const components = await ctx.db
    .query('assessmentComponents')
    .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
    .collect();
  const componentById = new Map(components.map((component) => [component._id, component]));

  let changed = 0;
  for (const entry of entries) {
    const learner = await ctx.db.get(entry.learnerId);
    if (!learner || learner.classId !== subject.classId) {
      appError('NOT_FOUND', 'Learner not found in this class.');
    }
    const component = componentById.get(entry.componentId);
    if (!component) appError('NOT_FOUND', 'Assessment component not found for this subject.');
    const validation = validateMarkValue(entry.value, component.max);
    if (validation) appError('VALIDATION', `${component.name}: ${validation}`);

    const existing = await ctx.db
      .query('marks')
      .withIndex('by_subjectId_learnerId', (q) =>
        q.eq('subjectId', subject._id).eq('learnerId', entry.learnerId),
      )
      .collect();
    const current = existing.find((mark) => mark.componentId === entry.componentId);
    if (entry.baseRevision !== undefined && current && current.revision > entry.baseRevision) {
      appError(
        'CONFLICT',
        `This mark changed on another device (current value ${current.value ?? 'blank'}, revision ${current.revision}).`,
      );
    }
    if (current && current.value === entry.value) continue;
    const now = nowIso();
    if (current) {
      await ctx.db.patch(current._id, {
        value: entry.value,
        enteredBy: actorId,
        updatedAt: now,
        revision: current.revision + 1,
      });
    } else {
      await ctx.db.insert('marks', {
        classId: subject.classId,
        clientId: `${subject.clientId}::${learner.clientId}::${component.clientId}`,
        subjectId: subject._id,
        learnerId: entry.learnerId,
        componentId: entry.componentId,
        value: entry.value,
        enteredBy: actorId,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      });
    }
    changed += 1;
  }

  if (changed > 0) {
    const cls = await ctx.db.get(subject.classId);
    if (cls) {
      await ctx.db.patch(cls._id, { revision: cls.revision + 1, updatedAt: nowIso() });
    }
  }
  return { changed };
}

export const save = mutation({
  args: {
    subjectId: v.id('subjects'),
    learnerId: v.id('learners'),
    componentId: v.id('assessmentComponents'),
    value: v.union(v.number(), v.null()),
    baseRevision: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { subject, cls } = await assertSubjectPermission(
      ctx,
      user._id,
      args.subjectId,
      'enterMarks',
    );
    const result = await applyMarks(ctx, user._id, subject, [args]);
    const recomputed = await recomputeClassResults(ctx, cls._id);
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'mark.update',
      entityType: 'mark',
      entityId: `${args.subjectId}:${args.learnerId}:${args.componentId}`,
      summary: `Updated a mark in ${subject.name} (${result.changed} change).`,
    });
    return {
      changed: result.changed,
      classRevision: (await ctx.db.get(cls._id))?.revision ?? cls.revision,
      overallFinalReady: recomputed.overallFinalReady,
    };
  },
});

export const saveBulk = mutation({
  args: {
    subjectId: v.id('subjects'),
    entries: v.array(
      v.object({
        learnerId: v.id('learners'),
        componentId: v.id('assessmentComponents'),
        value: v.union(v.number(), v.null()),
        baseRevision: v.optional(v.number()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { subject, cls } = await assertSubjectPermission(
      ctx,
      user._id,
      args.subjectId,
      'enterMarks',
    );
    const result = await applyMarks(ctx, user._id, subject, args.entries);
    const recomputed = await recomputeClassResults(ctx, cls._id);
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'mark.bulk',
      entityType: 'mark',
      entityId: args.subjectId,
      summary: `Bulk update of ${result.changed} mark(s) in ${subject.name}.`,
    });
    return {
      changed: result.changed,
      classRevision: (await ctx.db.get(cls._id))?.revision ?? cls.revision,
      overallFinalReady: recomputed.overallFinalReady,
    };
  },
});

export const listBySubject = query({
  args: { subjectId: v.id('subjects') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { subject } = await assertSubjectPermission(ctx, user._id, args.subjectId, 'view');
    const marks = await ctx.db
      .query('marks')
      .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
      .collect();
    const learners = await ctx.db
      .query('learners')
      .withIndex('by_classId', (q) => q.eq('classId', subject.classId))
      .collect();
    const scheme = await ctx.db.get(subject.schemeId);
    const components = scheme
      ? await ctx.db
          .query('assessmentComponents')
          .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
          .collect()
      : [];
    const results = await ctx.db
      .query('subjectResults')
      .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
      .collect();
    return {
      subject,
      learners: learners
        .filter((learner) => learner.status === 'active')
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
      components: components.sort((a, b) => a.order - b.order),
      marks,
      results,
    };
  },
});
