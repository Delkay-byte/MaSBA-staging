import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { appError, assertClassPermission, getViewer, writeAudit } from './lib/authz';
import { newOpaqueId, nowIso } from './lib/defaults';

const improvementStatus = v.union(
  v.literal('pending'),
  v.literal('improved'),
  v.literal('not-improved'),
  v.literal('continued-support'),
);

export const create = mutation({
  args: {
    classId: v.id('classes'),
    learnerId: v.optional(v.id('learners')),
    groupLabel: v.optional(v.string()),
    subjectId: v.optional(v.id('subjects')),
    topic: v.string(),
    observedDifficulty: v.string(),
    suggestedIntervention: v.string(),
    actionTaken: v.string(),
    startedAt: v.string(),
    followUpAt: v.string(),
    teacherNotes: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls } = await assertClassPermission(ctx, user._id, args.classId, 'edit');
    if (!args.learnerId && !args.groupLabel?.trim()) {
      appError('VALIDATION', 'Choose a learner or name the group.');
    }
    if (args.learnerId) {
      const learner = await ctx.db.get(args.learnerId);
      if (!learner || learner.classId !== cls._id) appError('NOT_FOUND', 'Learner not found.');
    }
    if (args.subjectId) {
      const subject = await ctx.db.get(args.subjectId);
      if (!subject || subject.classId !== cls._id) appError('NOT_FOUND', 'Subject not found.');
    }
    if (!args.topic.trim() || !args.observedDifficulty.trim()) {
      appError('VALIDATION', 'Record the topic and the observed difficulty.');
    }
    if (args.followUpAt < args.startedAt) {
      appError('VALIDATION', 'The follow-up date cannot be before the start date.');
    }
    const now = nowIso();
    const id = await ctx.db.insert('interventions', {
      classId: cls._id,
      clientId: newOpaqueId('intervention'),
      learnerId: args.learnerId,
      groupLabel: args.groupLabel?.trim() || undefined,
      subjectId: args.subjectId,
      topic: args.topic.trim(),
      observedDifficulty: args.observedDifficulty.trim(),
      suggestedIntervention: args.suggestedIntervention.trim(),
      actionTaken: args.actionTaken.trim(),
      startedAt: args.startedAt,
      followUpAt: args.followUpAt,
      status: 'planned',
      improvementStatus: 'pending',
      teacherNotes: args.teacherNotes.trim(),
      subsequentPerformance: null,
      evidence: '',
      createdBy: user._id,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    });
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'intervention.create',
      entityType: 'intervention',
      entityId: id,
      summary: `Recorded an intervention for ${args.topic.trim()}.`,
    });
    return id;
  },
});

export const update = mutation({
  args: {
    interventionId: v.id('interventions'),
    status: v.optional(
      v.union(
        v.literal('planned'),
        v.literal('in-progress'),
        v.literal('completed'),
        v.literal('cancelled'),
      ),
    ),
    improvementStatus: v.optional(improvementStatus),
    actionTaken: v.optional(v.string()),
    followUpAt: v.optional(v.string()),
    teacherNotes: v.optional(v.string()),
    subsequentPerformance: v.optional(v.union(v.number(), v.null())),
    evidence: v.optional(v.string()),
    expectedRevision: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const intervention = await ctx.db.get(args.interventionId);
    if (!intervention) appError('NOT_FOUND', 'Intervention not found.');
    await assertClassPermission(ctx, user._id, intervention.classId, 'edit');
    if (args.expectedRevision !== undefined && intervention.revision !== args.expectedRevision) {
      appError('CONFLICT', 'This intervention changed on another device. Reload before saving.');
    }
    const nextImprovement = args.improvementStatus ?? intervention.improvementStatus;
    const nextEvidence = args.evidence?.trim() ?? intervention.evidence;
    const nextPerformance =
      args.subsequentPerformance !== undefined
        ? args.subsequentPerformance
        : intervention.subsequentPerformance;
    if (nextImprovement === 'improved') {
      if (nextPerformance === null || !nextEvidence) {
        appError(
          'VALIDATION',
          'An intervention cannot be marked improved without later performance evidence and a written note.',
        );
      }
    }
    const patch: Record<string, unknown> = {
      updatedAt: nowIso(),
      revision: intervention.revision + 1,
    };
    if (args.status !== undefined) patch.status = args.status;
    if (args.improvementStatus !== undefined) patch.improvementStatus = args.improvementStatus;
    if (args.actionTaken !== undefined) patch.actionTaken = args.actionTaken.trim();
    if (args.followUpAt !== undefined) patch.followUpAt = args.followUpAt;
    if (args.teacherNotes !== undefined) patch.teacherNotes = args.teacherNotes.trim();
    if (args.subsequentPerformance !== undefined) {
      patch.subsequentPerformance = args.subsequentPerformance;
    }
    if (args.evidence !== undefined) patch.evidence = args.evidence.trim();
    await ctx.db.patch(intervention._id, patch);
    await writeAudit(ctx, {
      classId: intervention.classId,
      actorUserId: user._id,
      action: 'intervention.update',
      entityType: 'intervention',
      entityId: intervention._id,
      summary: `Updated intervention ${intervention.topic}.`,
    });
    return null;
  },
});

export const listByClass = query({
  args: {
    classId: v.id('classes'),
    learnerId: v.optional(v.id('learners')),
    status: v.optional(
      v.union(
        v.literal('planned'),
        v.literal('in-progress'),
        v.literal('completed'),
        v.literal('cancelled'),
        v.literal('all'),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const rows = await ctx.db
      .query('interventions')
      .withIndex('by_classId', (q) => q.eq('classId', args.classId))
      .collect();
    const today = new Date().toISOString().slice(0, 10);
    return rows
      .filter((row) => !args.learnerId || row.learnerId === args.learnerId)
      .filter((row) => !args.status || args.status === 'all' || row.status === args.status)
      .map((row) => ({
        ...row,
        overdue: row.followUpAt.slice(0, 10) < today && row.status !== 'completed',
      }))
      .sort((a, b) => a.followUpAt.localeCompare(b.followUpAt));
  },
});

export const summary = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const rows = await ctx.db
      .query('interventions')
      .withIndex('by_classId', (q) => q.eq('classId', args.classId))
      .collect();
    const today = new Date().toISOString().slice(0, 10);
    return {
      pending: rows.filter((row) => row.status === 'planned' || row.status === 'in-progress')
        .length,
      overdue: rows.filter(
        (row) => row.followUpAt.slice(0, 10) < today && row.status !== 'completed',
      ).length,
      completed: rows.filter((row) => row.status === 'completed').length,
      improved: rows.filter((row) => row.improvementStatus === 'improved').length,
      continuedSupport: rows.filter((row) => row.improvementStatus === 'continued-support').length,
      note: 'Improved counts only interventions with recorded later performance evidence.',
    };
  },
});

export const addObservation = mutation({
  args: {
    classId: v.id('classes'),
    learnerId: v.id('learners'),
    subjectId: v.optional(v.id('subjects')),
    note: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls } = await assertClassPermission(ctx, user._id, args.classId, 'edit');
    const learner = await ctx.db.get(args.learnerId);
    if (!learner || learner.classId !== cls._id) appError('NOT_FOUND', 'Learner not found.');
    if (args.subjectId) {
      const subject = await ctx.db.get(args.subjectId);
      if (!subject || subject.classId !== cls._id) appError('NOT_FOUND', 'Subject not found.');
    }
    if (!args.note.trim()) appError('VALIDATION', 'Write an observation.');
    const now = nowIso();
    return ctx.db.insert('observations', {
      classId: cls._id,
      clientId: newOpaqueId('observation'),
      learnerId: learner._id,
      subjectId: args.subjectId,
      note: args.note.trim(),
      createdBy: user._id,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    });
  },
});

export const acknowledgeRisk = mutation({
  args: {
    classId: v.id('classes'),
    learnerId: v.id('learners'),
    indicatorKey: v.string(),
    status: v.union(v.literal('acknowledged'), v.literal('dismissed'), v.literal('follow-up')),
    note: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls } = await assertClassPermission(ctx, user._id, args.classId, 'edit');
    const learner = await ctx.db.get(args.learnerId);
    if (!learner || learner.classId !== cls._id) appError('NOT_FOUND', 'Learner not found.');
    const existing = await ctx.db
      .query('riskAcknowledgements')
      .withIndex('by_classId_learnerId_indicatorKey', (q) =>
        q.eq('classId', cls._id).eq('learnerId', learner._id).eq('indicatorKey', args.indicatorKey),
      )
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        status: args.status,
        note: args.note.trim(),
        updatedBy: user._id,
        updatedAt: nowIso(),
        revision: existing.revision + 1,
      });
    } else {
      await ctx.db.insert('riskAcknowledgements', {
        classId: cls._id,
        clientId: newOpaqueId('risk'),
        learnerId: learner._id,
        indicatorKey: args.indicatorKey,
        status: args.status,
        note: args.note.trim(),
        updatedBy: user._id,
        updatedAt: nowIso(),
        revision: 1,
      });
    }
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'risk.acknowledge',
      entityType: 'learner',
      entityId: learner._id,
      summary: `Risk indicator ${args.indicatorKey}: ${args.status}.`,
    });
    return null;
  },
});
