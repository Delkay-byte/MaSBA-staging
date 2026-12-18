import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import {
  appError,
  assertClassPermission,
  assertLearnerAccess,
  getViewer,
  writeAudit,
} from './lib/authz';
import { cleanName, newOpaqueId, normalizeName, nowIso } from './lib/defaults';
import { recomputeClassResults } from './lib/assessment';
import {
  cleanAdmissionNumber,
  normalizeAdmissionNumber,
  syncLearnerAdmissionNumber,
  validateAdmissionNumberFormat,
} from './lib/admissionNumbers';

const gender = v.union(v.literal('boy'), v.literal('girl'), v.literal('unspecified'));
const learnerStatus = v.union(v.literal('active'), v.literal('inactive'), v.literal('transferred'));

export const listByClass = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const learners = await ctx.db
      .query('learners')
      .withIndex('by_classId', (q) => q.eq('classId', args.classId))
      .collect();
    return learners.sort((a, b) => a.fullName.localeCompare(b.fullName));
  },
});

export const create = mutation({
  args: {
    classId: v.id('classes'),
    fullName: v.string(),
    gender: v.optional(gender),
    masterId: v.optional(v.string()),
    admissionNumber: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls } = await assertClassPermission(ctx, user._id, args.classId, 'edit');
    const fullName = cleanName(args.fullName);
    if (!fullName) appError('VALIDATION', 'Enter the learner name.');
    if (fullName.length > 160) appError('VALIDATION', 'Learner name is too long.');
    let admissionNumber: string | undefined;
    if (args.admissionNumber !== undefined) {
      const formatIssue = validateAdmissionNumberFormat(args.admissionNumber);
      if (formatIssue) appError('VALIDATION', formatIssue);
      admissionNumber = cleanAdmissionNumber(args.admissionNumber);
    }
    const masterId = args.masterId?.trim() || newOpaqueId('person');
    const existing = await ctx.db
      .query('learners')
      .withIndex('by_classId_masterId', (q) => q.eq('classId', cls._id).eq('masterId', masterId))
      .unique();
    if (existing) appError('DUPLICATE', 'This learner is already in this class.');
    const now = nowIso();
    const learnerId = await ctx.db.insert('learners', {
      classId: cls._id,
      clientId: newOpaqueId('learner'),
      masterId,
      fullName,
      normalizedName: normalizeName(fullName),
      ...(admissionNumber
        ? {
            admissionNumber,
            admissionNumberNormalized: normalizeAdmissionNumber(admissionNumber),
          }
        : {}),
      gender: args.gender ?? 'unspecified',
      status: 'active',
      createdBy: user._id,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    });
    await syncLearnerAdmissionNumber(ctx, {
      ownerUserId: cls.ownerUserId,
      classId: cls._id,
      learnerId,
      masterId,
      admissionNumber,
    });
    await ctx.db.patch(cls._id, { revision: cls.revision + 1, updatedAt: now });
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'learner.create',
      entityType: 'learner',
      entityId: learnerId,
      summary: `Added learner ${fullName}${admissionNumber ? ` (admission ${admissionNumber})` : ''}.`,
    });
    await recomputeClassResults(ctx, cls._id);
    return learnerId;
  },
});

export const update = mutation({
  args: {
    learnerId: v.id('learners'),
    fullName: v.optional(v.string()),
    gender: v.optional(gender),
    status: v.optional(learnerStatus),
    admissionNumber: v.optional(v.string()),
    expectedRevision: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { learner, cls } = await assertLearnerAccess(ctx, user._id, args.learnerId, 'edit');
    if (args.expectedRevision !== undefined && learner.revision !== args.expectedRevision) {
      appError('CONFLICT', 'This learner changed on another device. Reload before saving.');
    }
    const patch: Record<string, unknown> = {
      updatedAt: nowIso(),
      revision: learner.revision + 1,
    };
    if (args.fullName !== undefined) {
      const fullName = cleanName(args.fullName);
      if (!fullName) appError('VALIDATION', 'Enter the learner name.');
      patch.fullName = fullName;
      patch.normalizedName = normalizeName(fullName);
    }
    if (args.admissionNumber !== undefined) {
      const formatIssue = validateAdmissionNumberFormat(args.admissionNumber);
      if (formatIssue) appError('VALIDATION', formatIssue);
      const admissionNumber = cleanAdmissionNumber(args.admissionNumber);
      patch.admissionNumber = admissionNumber;
      patch.admissionNumberNormalized = normalizeAdmissionNumber(admissionNumber);
    }
    if (args.gender !== undefined) patch.gender = args.gender;
    if (args.status !== undefined) patch.status = args.status;
    await ctx.db.patch(learner._id, patch);
    if (args.admissionNumber !== undefined) {
      await syncLearnerAdmissionNumber(ctx, {
        ownerUserId: cls.ownerUserId,
        classId: cls._id,
        learnerId: learner._id,
        masterId: learner.masterId,
        admissionNumber: patch.admissionNumber as string,
      });
    }
    await ctx.db.patch(cls._id, { revision: cls.revision + 1, updatedAt: nowIso() });
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'learner.update',
      entityType: 'learner',
      entityId: learner._id,
      summary: `Updated learner ${(patch.fullName as string | undefined) ?? learner.fullName}.`,
      changedFields: Object.keys(patch).filter((key) => key !== 'updatedAt' && key !== 'revision'),
    });
    await recomputeClassResults(ctx, cls._id);
    return { revision: learner.revision + 1 };
  },
});
