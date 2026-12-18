import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import {
  appError,
  assertClassPermission,
  assertSubjectPermission,
  getViewer,
  writeAudit,
} from './lib/authz';
import { nowIso } from './lib/defaults';
import { computeOverallResults, computeSubjectResults } from './lib/assessment';
import { subjectsForOverall } from './lib/owop';

export const subjectResults = query({
  args: { subjectId: v.id('subjects') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { subject } = await assertSubjectPermission(ctx, user._id, args.subjectId, 'view');
    const rows = await ctx.db
      .query('subjectResults')
      .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
      .collect();
    return rows
      .filter((row) => row.finalPosition !== null || row.provisionalPosition !== null)
      .sort(
        (a, b) =>
          (a.finalPosition ?? a.provisionalPosition ?? 9999) -
          (b.finalPosition ?? b.provisionalPosition ?? 9999),
      );
  },
});

export const overallResults = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const overall = await computeOverallResults(ctx, args.classId);
    const rows = await ctx.db
      .query('overallResults')
      .withIndex('by_classId', (q) => q.eq('classId', args.classId))
      .collect();
    return {
      finalReady: overall.finalReady,
      blockingReason: overall.blockingReason,
      subjectCount: overall.subjectCount,
      rows: rows.sort(
        (a, b) =>
          (a.finalPosition ?? a.provisionalPosition ?? 9999) -
          (b.finalPosition ?? b.provisionalPosition ?? 9999),
      ),
    };
  },
});

export const listFinalizations = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    return ctx.db
      .query('finalizations')
      .withIndex('by_classId_scope', (q) => q.eq('classId', args.classId))
      .collect();
  },
});

export const finalizeSubject = mutation({
  args: { subjectId: v.id('subjects'), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { subject, cls } = await assertSubjectPermission(
      ctx,
      user._id,
      args.subjectId,
      'finalize',
    );
    const results = await computeSubjectResults(ctx, subject);
    if (results.length === 0) appError('VALIDATION', 'There are no learners to finalize.');
    if (results.some((result) => !result.complete)) {
      appError('VALIDATION', 'Subject results cannot be finalized while marks are incomplete.');
    }
    const existing = (
      await ctx.db
        .query('finalizations')
        .withIndex('by_classId_scope', (q) => q.eq('classId', cls._id).eq('scope', 'subject'))
        .collect()
    ).find((row) => row.subjectId === subject._id);
    const now = nowIso();
    if (existing) {
      await ctx.db.patch(existing._id, {
        finalizedAt: now,
        finalizedBy: user._id,
        reopenedAt: undefined,
        reopenedBy: undefined,
        note: args.note,
      });
    } else {
      await ctx.db.insert('finalizations', {
        classId: cls._id,
        clientId: `final_subject_${subject.clientId}`,
        scope: 'subject',
        subjectId: subject._id,
        finalizedAt: now,
        finalizedBy: user._id,
        note: args.note,
      });
    }
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'results.finalize.subject',
      entityType: 'subject',
      entityId: subject._id,
      summary: `Finalized results for ${subject.name}.`,
    });
    return null;
  },
});

export const finalizeOverall = mutation({
  args: { classId: v.id('classes'), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls } = await assertClassPermission(ctx, user._id, args.classId, 'finalize');
    const overall = await computeOverallResults(ctx, cls._id);
    if (!overall.finalReady) {
      appError(
        'VALIDATION',
        overall.blockingReason === 'fewer-than-two-subjects'
          ? 'Overall results need at least two required subjects with results.'
          : 'Overall results cannot be finalized until every learner has complete results for all required subjects.',
      );
    }
    const existing = (
      await ctx.db
        .query('finalizations')
        .withIndex('by_classId_scope', (q) => q.eq('classId', cls._id).eq('scope', 'overall'))
        .collect()
    )[0];
    const now = nowIso();
    if (existing) {
      await ctx.db.patch(existing._id, {
        finalizedAt: now,
        finalizedBy: user._id,
        reopenedAt: undefined,
        reopenedBy: undefined,
        note: args.note,
      });
    } else {
      await ctx.db.insert('finalizations', {
        classId: cls._id,
        clientId: `final_overall_${cls.clientId}`,
        scope: 'overall',
        finalizedAt: now,
        finalizedBy: user._id,
        note: args.note,
      });
    }

    // Capture the term snapshot used for historical comparisons.
    const subjects = subjectsForOverall(
      cls,
      await ctx.db
        .query('subjects')
        .withIndex('by_classId', (q) => q.eq('classId', cls._id))
        .collect(),
    );
    const subjectMaps = new Map<string, Map<string, number | null>>();
    for (const subject of subjects) {
      const results = await computeSubjectResults(ctx, subject);
      subjectMaps.set(
        subject._id,
        new Map(results.map((result) => [result.learnerId, result.percentage])),
      );
    }
    const oldSnapshots = await ctx.db
      .query('performanceSnapshots')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .collect();
    for (const snapshot of oldSnapshots) {
      if (snapshot.termId === cls.termId) await ctx.db.delete(snapshot._id);
    }
    for (const result of overall.results) {
      const learner = await ctx.db.get(result.learnerId);
      if (!learner) continue;
      const subjectPercentages: Record<string, number | null> = {};
      const subjectPositions: Record<string, number | null> = {};
      for (const subject of subjects) {
        subjectPercentages[subject._id] = subjectMaps.get(subject._id)?.get(learner._id) ?? null;
        const subjectRows = await ctx.db
          .query('subjectResults')
          .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
          .collect();
        const subjectRow = subjectRows.find((row) => row.learnerId === learner._id);
        subjectPositions[subject._id] =
          subjectRow?.finalPosition ?? subjectRow?.provisionalPosition ?? null;
      }
      await ctx.db.insert('performanceSnapshots', {
        classId: cls._id,
        learnerId: learner._id,
        masterId: learner.masterId,
        termId: cls.termId,
        gender: learner.gender,
        average: result.average,
        overallPosition: result.finalPosition ?? result.provisionalPosition ?? null,
        subjectPercentages,
        subjectPositions,
        capturedBy: user._id,
        capturedAt: now,
      });
    }

    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'results.finalize.overall',
      entityType: 'class',
      entityId: cls._id,
      summary: 'Finalized overall class results.',
    });
    return null;
  },
});

export const reopen = mutation({
  args: { finalizationId: v.id('finalizations'), note: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const finalization = await ctx.db.get(args.finalizationId);
    if (!finalization) appError('NOT_FOUND', 'Finalization not found.');
    await assertClassPermission(ctx, user._id, finalization.classId, 'finalize');
    const note = args.note.trim();
    if (!note) appError('VALIDATION', 'Write a reason for reopening results.');
    await ctx.db.patch(finalization._id, {
      reopenedAt: nowIso(),
      reopenedBy: user._id,
      note,
    });
    await writeAudit(ctx, {
      classId: finalization.classId,
      actorUserId: user._id,
      action: 'results.reopen',
      entityType: finalization.scope,
      entityId: finalization.subjectId ?? finalization.classId,
      summary: `Reopened results: ${note}`,
    });
    return null;
  },
});

/** Brief for the teacher before parent meetings or report cards. */
export const reportCardView = query({
  args: { classId: v.id('classes'), learnerId: v.id('learners') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls } = await assertClassPermission(ctx, user._id, args.classId, 'view');
    const learner = await ctx.db.get(args.learnerId);
    if (!learner || learner.classId !== cls._id) appError('NOT_FOUND', 'Learner not found.');
    const overallRows = await ctx.db
      .query('overallResults')
      .withIndex('by_learnerId', (q) => q.eq('learnerId', learner._id))
      .collect();
    const overall = overallRows.find((row) => row.classId === cls._id) ?? null;
    const subjects = await ctx.db
      .query('subjects')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .collect();
    const subjectRows = [];
    for (const subject of subjects) {
      const rows = await ctx.db
        .query('subjectResults')
        .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
        .collect();
      const row = rows.find((result) => result.learnerId === learner._id);
      if (row) subjectRows.push({ subject: subject.name, ...row });
    }
    const observations = await ctx.db
      .query('observations')
      .withIndex('by_learnerId', (q) => q.eq('learnerId', learner._id))
      .collect();
    const interventions = await ctx.db
      .query('interventions')
      .withIndex('by_classId_learnerId', (q) =>
        q.eq('classId', cls._id).eq('learnerId', learner._id),
      )
      .collect();
    return {
      class: cls,
      learner,
      overall,
      subjects: subjectRows,
      observations,
      interventions,
      overallAvailable: overall?.finalPosition !== null && overall?.finalPosition !== undefined,
    };
  },
});
