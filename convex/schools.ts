import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { appError, assertClassPermission, getViewer, writeAudit } from './lib/authz';
import { nowIso } from './lib/defaults';
import { recomputeClassResults } from './lib/assessment';

const IDENTITY_MAX = 160;

/**
 * The school's own identity, shared by every class of one workspace owner.
 * It is not the signed-in teacher's personal profile.
 */
export const schoolIdentity = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls } = await assertClassPermission(ctx, user._id, args.classId, 'view');
    const profile = await ctx.db
      .query('schoolProfiles')
      .withIndex('by_ownerUserId', (q) => q.eq('ownerUserId', cls.ownerUserId))
      .unique();
    if (!profile) return null;
    return {
      schoolName: profile.schoolName,
      schoolSubheading: profile.schoolSubheading,
      rankingPolicy: profile.rankingPolicy ?? 'weighted_average',
      updatedAt: profile.updatedAt,
    };
  },
});

export const saveSchoolIdentity = mutation({
  args: {
    classId: v.id('classes'),
    schoolName: v.string(),
    schoolSubheading: v.string(),
    operationId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls, membership } = await assertClassPermission(
      ctx,
      user._id,
      args.classId,
      'finalize',
    );
    if (membership.role !== 'class_teacher') {
      appError('FORBIDDEN', 'Only the Class Teacher can change the school identity.');
    }
    const schoolName = args.schoolName.trim();
    const schoolSubheading = args.schoolSubheading.trim();
    if (!schoolName) appError('VALIDATION', 'The school name is required.');
    if (schoolName.length > IDENTITY_MAX || schoolSubheading.length > IDENTITY_MAX) {
      appError('VALIDATION', 'School identity text is too long.');
    }

    // A retried operation returns its original acknowledgement.
    const priorAudit = (
      await ctx.db
        .query('auditRecords')
        .withIndex('by_classId', (q) => q.eq('classId', args.classId))
        .collect()
    ).find((row) => row.operationId === args.operationId && row.action === 'school.identity.save');
    if (priorAudit) {
      return { duplicate: true, schoolName, schoolSubheading };
    }

    const at = nowIso();
    const existing = await ctx.db
      .query('schoolProfiles')
      .withIndex('by_ownerUserId', (q) => q.eq('ownerUserId', cls.ownerUserId))
      .unique();
    let entityId: string;
    if (existing) {
      await ctx.db.patch(existing._id, {
        schoolName,
        schoolSubheading,
        updatedBy: user._id,
        updatedAt: at,
      });
      entityId = existing._id;
    } else {
      entityId = await ctx.db.insert('schoolProfiles', {
        ownerUserId: cls.ownerUserId,
        schoolName,
        schoolSubheading,
        updatedBy: user._id,
        createdAt: at,
        updatedAt: at,
      });
    }
    await writeAudit(ctx, {
      classId: args.classId,
      actorUserId: user._id,
      action: 'school.identity.save',
      entityType: 'schoolProfile',
      entityId,
      summary: 'Updated the school identity printed on official documents.',
      operationId: args.operationId,
    });
    return { duplicate: false, schoolName, schoolSubheading };
  },
});

/**
 * Explicit, audited school-level ranking policy change. Only the Class Teacher
 * of a class in the workspace can set it. Missing configuration keeps the
 * original weighted-average rule for every other school.
 */
export const setRankingPolicy = mutation({
  args: {
    classId: v.id('classes'),
    rankingPolicy: v.union(v.literal('weighted_average'), v.literal('sum_of_subject_totals')),
    reason: v.optional(v.string()),
    operationId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls, membership } = await assertClassPermission(
      ctx,
      user._id,
      args.classId,
      'finalize',
    );
    if (membership.role !== 'class_teacher') {
      appError('FORBIDDEN', 'Only the Class Teacher can change the school ranking policy.');
    }
    const reason = args.reason?.trim();
    if (reason && reason.length > 500) appError('VALIDATION', 'Reason is too long.');

    const priorAudit = (
      await ctx.db
        .query('auditRecords')
        .withIndex('by_classId', (q) => q.eq('classId', args.classId))
        .collect()
    ).find(
      (row) => row.operationId === args.operationId && row.action === 'school.rankingPolicy.set',
    );
    if (priorAudit) {
      return { duplicate: true, rankingPolicy: args.rankingPolicy };
    }

    const at = nowIso();
    const existing = await ctx.db
      .query('schoolProfiles')
      .withIndex('by_ownerUserId', (q) => q.eq('ownerUserId', cls.ownerUserId))
      .unique();
    let entityId: string;
    if (existing) {
      await ctx.db.patch(existing._id, {
        rankingPolicy: args.rankingPolicy,
        updatedBy: user._id,
        updatedAt: at,
      });
      entityId = existing._id;
    } else {
      entityId = await ctx.db.insert('schoolProfiles', {
        ownerUserId: cls.ownerUserId,
        schoolName: '',
        schoolSubheading: '',
        rankingPolicy: args.rankingPolicy,
        updatedBy: user._id,
        createdAt: at,
        updatedAt: at,
      });
    }
    await writeAudit(ctx, {
      classId: args.classId,
      actorUserId: user._id,
      action: 'school.rankingPolicy.set',
      entityType: 'schoolProfile',
      entityId,
      summary: `School ranking policy set to ${args.rankingPolicy}${reason ? ` (${reason})` : ''}.`,
      operationId: args.operationId,
    });
    // Recompute persisted overall positions for this school's classes using the
    // same canonical engine. Other schools are untouched.
    const workspaceClasses = await ctx.db
      .query('classes')
      .withIndex('by_ownerUserId', (q) => q.eq('ownerUserId', cls.ownerUserId))
      .collect();
    for (const workspaceClass of workspaceClasses) {
      await recomputeClassResults(ctx, workspaceClass._id);
    }
    return { duplicate: false, rankingPolicy: args.rankingPolicy };
  },
});
