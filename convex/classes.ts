import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { appError, assertClassPermission, getViewer, writeAudit } from './lib/authz';
import { newOpaqueId, nowIso } from './lib/defaults';
import { recomputeClassResults } from './lib/assessment';

const classTeacherPermissions = { view: true, enterMarks: true, edit: true, finalize: true };

export const create = mutation({
  args: {
    termId: v.id('terms'),
    name: v.string(),
    level: v.string(),
    owopEnabled: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const term = await ctx.db.get(args.termId);
    if (!term || term.ownerUserId !== user._id) {
      appError('NOT_FOUND', 'Term not found or not accessible.');
    }
    const name = args.name.trim();
    if (!name) appError('VALIDATION', 'Enter a class name.');
    const existingClasses = await ctx.db
      .query('classes')
      .withIndex('by_termId', (q) => q.eq('termId', term._id))
      .collect();
    if (existingClasses.some((cls) => cls.name.trim().toLowerCase() === name.toLowerCase())) {
      appError('VALIDATION', `A class named ${name} already exists in this term.`);
    }
    const now = nowIso();
    const classId = await ctx.db.insert('classes', {
      ownerUserId: user._id,
      clientId: newOpaqueId('class'),
      termId: term._id,
      name,
      level: args.level.trim() || name,
      ...(args.owopEnabled !== undefined ? { owopEnabled: args.owopEnabled } : {}),
      createdAt: now,
      updatedAt: now,
      revision: 1,
    });
    await ctx.db.insert('classMemberships', {
      classId,
      userId: user._id,
      role: 'class_teacher',
      permissions: classTeacherPermissions,
      status: 'active',
      acceptedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      classId,
      actorUserId: user._id,
      action: 'class.create',
      entityType: 'class',
      entityId: classId,
      summary: `Created class ${name}.`,
    });
    return classId;
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    const memberships = await ctx.db
      .query('classMemberships')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .collect();
    const active = memberships.filter((membership) => membership.status === 'active');
    const rows = [];
    for (const membership of active) {
      const cls = await ctx.db.get(membership.classId);
      if (!cls) continue;
      const term = await ctx.db.get(cls.termId);
      const year = term ? await ctx.db.get(term.academicYearId) : null;
      const subjects = await ctx.db
        .query('subjects')
        .withIndex('by_classId', (q) => q.eq('classId', cls._id))
        .collect();
      const learners = await ctx.db
        .query('learners')
        .withIndex('by_classId', (q) => q.eq('classId', cls._id))
        .collect();
      rows.push({
        classId: cls._id,
        name: cls.name,
        level: cls.level,
        termId: cls.termId,
        termName: term?.name ?? '',
        academicYearId: term?.academicYearId ?? null,
        academicYearName: year?.name ?? '',
        role: membership.role,
        permissions: membership.permissions,
        subjectCount: subjects.length,
        learnerCount: learners.filter((learner) => learner.status === 'active').length,
        isActive: false,
      });
    }
    return rows;
  },
});

export const get = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls, membership } = await assertClassPermission(ctx, user._id, args.classId, 'view');
    const learners = await ctx.db
      .query('learners')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .collect();
    const subjects = await ctx.db
      .query('subjects')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .collect();
    return {
      class: cls,
      membership,
      learnerCount: learners.filter((learner) => learner.status === 'active').length,
      subjectCount: subjects.length,
    };
  },
});

export const update = mutation({
  args: {
    classId: v.id('classes'),
    name: v.string(),
    level: v.string(),
    owopEnabled: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls } = await assertClassPermission(ctx, user._id, args.classId, 'edit');
    const name = args.name.trim();
    if (!name) appError('VALIDATION', 'Enter a class name.');
    await ctx.db.patch(cls._id, {
      name,
      level: args.level.trim() || name,
      ...(args.owopEnabled !== undefined ? { owopEnabled: args.owopEnabled } : {}),
      updatedAt: nowIso(),
      revision: cls.revision + 1,
    });
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'class.update',
      entityType: 'class',
      entityId: cls._id,
      summary: `Updated class ${name}.`,
    });
    return null;
  },
});

/** Recomputes authoritative results on demand for an authorised class. */
export const recompute = mutation({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'finalize');
    return recomputeClassResults(ctx, args.classId);
  },
});
