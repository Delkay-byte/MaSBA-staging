import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import {
  appError,
  assertClassPermission,
  assertSubjectPermission,
  classRole,
  getViewer,
  writeAudit,
} from './lib/authz';
import {
  DEFAULT_ASSESSMENT_COMPONENTS,
  DEFAULT_EXAM_SCALE_MAX,
  cleanName,
  newOpaqueId,
  nowIso,
} from './lib/defaults';
import { recomputeClassResults, schemeMaxima } from './lib/assessment';
import { isBasicOneToNine, isOwopSubjectName } from './lib/owop';

const componentInput = v.object({
  id: v.optional(v.string()),
  name: v.string(),
  kind: v.union(v.literal('ca'), v.literal('exam')),
  max: v.number(),
  order: v.number(),
});

export const listByClass = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const subjects = await ctx.db
      .query('subjects')
      .withIndex('by_classId', (q) => q.eq('classId', args.classId))
      .collect();
    const assignments = await ctx.db
      .query('teachingAssignments')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .collect();
    const mine = new Set(
      assignments
        .filter((assignment) => assignment.canEnterMarks)
        .map((assignment) => assignment.subjectId),
    );
    return subjects
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((subject) => ({ ...subject, assignedToMe: mine.has(subject._id) }));
  },
});

export const getScheme = query({
  args: { subjectId: v.id('subjects') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { subject } = await assertSubjectPermission(ctx, user._id, args.subjectId, 'view');
    const scheme = await ctx.db.get(subject.schemeId);
    if (!scheme) return null;
    const components = await ctx.db
      .query('assessmentComponents')
      .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
      .collect();
    return { scheme, components: components.sort((a, b) => a.order - b.order) };
  },
});

export const create = mutation({
  args: {
    classId: v.id('classes'),
    name: v.string(),
    code: v.optional(v.string()),
    includeInOverall: v.optional(v.boolean()),
    components: v.optional(v.array(componentInput)),
    examScaleMax: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls, membership } = await assertClassPermission(ctx, user._id, args.classId, 'edit');
    if (classRole(membership.role) !== 'class_teacher') {
      appError('FORBIDDEN', 'Only the Class Teacher can add subjects to a class.');
    }
    const name = cleanName(args.name);
    if (!name) appError('VALIDATION', 'Enter a subject name.');
    if (isBasicOneToNine(cls.level) && isOwopSubjectName(name)) {
      appError('VALIDATION', 'Our World Our People (OWOP) is not assessed in Basic 1-9.');
    }
    const existingSubjects = await ctx.db
      .query('subjects')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .collect();
    if (
      existingSubjects.some(
        (subject) => cleanName(subject.name).toLowerCase() === name.toLowerCase(),
      )
    ) {
      appError('VALIDATION', `A subject named ${name} already exists in this class.`);
    }
    let code = (args.code ?? '').trim().toUpperCase();
    if (code && !/^[A-Z0-9._-]{1,12}$/.test(code)) {
      appError(
        'VALIDATION',
        'Subject code must be 1 to 12 letters, numbers, dots, hyphens or underscores.',
      );
    }
    if (!code)
      code =
        name
          .replace(/[^A-Za-z0-9]/g, '')
          .slice(0, 3)
          .toUpperCase() || 'SUB';
    if (existingSubjects.some((subject) => subject.code.toUpperCase() === code)) {
      appError('VALIDATION', `A subject with code ${code} already exists in this class.`);
    }
    const components: {
      id?: string;
      name: string;
      kind: 'ca' | 'exam';
      max: number;
      order: number;
    }[] = args.components ?? DEFAULT_ASSESSMENT_COMPONENTS;
    if (components.filter((component) => component.kind === 'exam').length !== 1) {
      appError('VALIDATION', 'A scheme needs exactly one examination component.');
    }
    for (const component of components) {
      if (!(component.max > 0)) appError('VALIDATION', 'Every component needs a positive maximum.');
    }
    if (args.examScaleMax !== undefined && !(args.examScaleMax > 0)) {
      appError('VALIDATION', 'The examination scale maximum must be greater than zero.');
    }
    const now = nowIso();
    const schemeId = await ctx.db.insert('assessmentSchemes', {
      classId: cls._id,
      clientId: newOpaqueId('scheme'),
      name: `${name} scheme`,
      examScaleMax: args.examScaleMax ?? DEFAULT_EXAM_SCALE_MAX,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    });
    for (const component of components) {
      await ctx.db.insert('assessmentComponents', {
        schemeId,
        clientId: component.id ?? newOpaqueId('component'),
        name: cleanName(component.name) || 'Component',
        kind: component.kind,
        max: component.max,
        order: component.order,
        createdAt: now,
      });
    }
    const subjectId = await ctx.db.insert('subjects', {
      classId: cls._id,
      clientId: newOpaqueId('subject'),
      name,
      code,
      schemeId,
      includeInOverall: isOwopSubjectName(name)
        ? cls.owopEnabled === true && (args.includeInOverall ?? true)
        : (args.includeInOverall ?? true),
      teacherLabel: '',
      createdAt: now,
      updatedAt: now,
      revision: 1,
    });
    await ctx.db.insert('teachingAssignments', {
      classId: cls._id,
      subjectId,
      userId: user._id,
      canEnterMarks: true,
      canFinalize: true,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.patch(cls._id, { revision: cls.revision + 1, updatedAt: now });
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'subject.create',
      entityType: 'subject',
      entityId: subjectId,
      summary: `Added subject ${name}.`,
    });
    await recomputeClassResults(ctx, cls._id);
    return subjectId;
  },
});

export const update = mutation({
  args: {
    subjectId: v.id('subjects'),
    name: v.optional(v.string()),
    includeInOverall: v.optional(v.boolean()),
    teacherLabel: v.optional(v.string()),
    expectedRevision: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { subject, cls } = await assertSubjectPermission(ctx, user._id, args.subjectId, 'edit');
    if (args.expectedRevision !== undefined && subject.revision !== args.expectedRevision) {
      appError('CONFLICT', 'This subject changed on another device. Reload before saving.');
    }
    const patch: Record<string, unknown> = { updatedAt: nowIso(), revision: subject.revision + 1 };
    let effectiveName = subject.name;
    if (args.name !== undefined) {
      const name = cleanName(args.name);
      if (!name) appError('VALIDATION', 'Enter a subject name.');
      if (isBasicOneToNine(cls.level) && isOwopSubjectName(name)) {
        appError('VALIDATION', 'Our World Our People (OWOP) is not assessed in Basic 1-9.');
      }
      effectiveName = name;
      patch.name = name;
      patch.code = name.slice(0, 3).toUpperCase();
    }
    const owopExcluded = isBasicOneToNine(cls.level) && isOwopSubjectName(effectiveName);
    if (owopExcluded) patch.includeInOverall = false;
    else if (args.includeInOverall !== undefined) patch.includeInOverall = args.includeInOverall;
    if (args.teacherLabel !== undefined) patch.teacherLabel = args.teacherLabel.trim();
    await ctx.db.patch(subject._id, patch);
    await ctx.db.patch(cls._id, { revision: cls.revision + 1, updatedAt: nowIso() });
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'subject.update',
      entityType: 'subject',
      entityId: subject._id,
      summary: `Updated subject ${(patch.name as string | undefined) ?? subject.name}.`,
    });
    await recomputeClassResults(ctx, cls._id);
    return null;
  },
});

export const updateScheme = mutation({
  args: {
    subjectId: v.id('subjects'),
    examScaleMax: v.number(),
    components: v.array(componentInput),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { subject, cls } = await assertSubjectPermission(ctx, user._id, args.subjectId, 'edit');
    if (!(args.examScaleMax > 0)) appError('VALIDATION', 'Exam scale must be positive.');
    if (args.components.filter((component) => component.kind === 'exam').length !== 1) {
      appError('VALIDATION', 'A scheme needs exactly one examination component.');
    }
    for (const component of args.components) {
      if (!(component.max > 0)) appError('VALIDATION', 'Every component needs a positive maximum.');
    }
    const scheme = await ctx.db.get(subject.schemeId);
    if (!scheme) appError('NOT_FOUND', 'Assessment scheme not found.');
    const existing = await ctx.db
      .query('assessmentComponents')
      .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
      .collect();
    const keepIds = new Set(args.components.map((component) => component.id).filter(Boolean));
    for (const component of existing) {
      if (keepIds.has(component._id)) continue;
      const used = await ctx.db
        .query('marks')
        .withIndex('by_subjectId_learnerId', (q) => q.eq('subjectId', subject._id))
        .collect();
      if (used.some((mark) => mark.componentId === component._id)) {
        appError(
          'VALIDATION',
          `Cannot remove ${component.name} because marks were entered for it.`,
        );
      }
      await ctx.db.delete(component._id);
    }
    const now = nowIso();
    for (const component of args.components) {
      if (component.id) {
        const target = existing.find((item) => item._id === component.id);
        if (target) {
          await ctx.db.patch(target._id, {
            name: cleanName(component.name) || target.name,
            kind: component.kind,
            max: component.max,
            order: component.order,
          });
          continue;
        }
      }
      await ctx.db.insert('assessmentComponents', {
        schemeId: scheme._id,
        clientId: component.id ?? newOpaqueId('component'),
        name: cleanName(component.name) || 'Component',
        kind: component.kind,
        max: component.max,
        order: component.order,
        createdAt: now,
      });
    }
    await ctx.db.patch(scheme._id, {
      examScaleMax: args.examScaleMax,
      updatedAt: now,
      revision: scheme.revision + 1,
    });
    await ctx.db.patch(cls._id, { revision: cls.revision + 1, updatedAt: now });
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'scheme.update',
      entityType: 'scheme',
      entityId: scheme._id,
      summary: `Updated assessment scheme for ${subject.name}.`,
    });
    await recomputeClassResults(ctx, cls._id);
    return null;
  },
});

export const assignTeacher = mutation({
  args: {
    subjectId: v.id('subjects'),
    teacherUserId: v.id('users'),
    canEnterMarks: v.boolean(),
    canFinalize: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { subject, cls, membership } = await assertSubjectPermission(
      ctx,
      user._id,
      args.subjectId,
      'finalize',
    );
    if (classRole(membership.role) !== 'class_teacher') {
      appError('FORBIDDEN', 'Only the Class Teacher can assign teachers.');
    }
    const teacher = await ctx.db.get(args.teacherUserId);
    if (!teacher) appError('NOT_FOUND', 'Teacher not found.');
    const teacherMembership = await ctx.db
      .query('classMemberships')
      .withIndex('by_classId_userId', (q) =>
        q.eq('classId', cls._id).eq('userId', args.teacherUserId),
      )
      .unique();
    if (!teacherMembership || teacherMembership.status !== 'active') {
      appError('VALIDATION', 'Invite and accept the teacher into this class first.');
    }
    const existing = await ctx.db
      .query('teachingAssignments')
      .withIndex('by_subjectId_userId', (q) =>
        q.eq('subjectId', subject._id).eq('userId', args.teacherUserId),
      )
      .unique();
    const now = nowIso();
    if (existing) {
      await ctx.db.patch(existing._id, {
        canEnterMarks: args.canEnterMarks,
        canFinalize: args.canFinalize,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert('teachingAssignments', {
        classId: cls._id,
        subjectId: subject._id,
        userId: args.teacherUserId,
        canEnterMarks: args.canEnterMarks,
        canFinalize: args.canFinalize,
        createdAt: now,
        updatedAt: now,
      });
    }
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'teachingAssignment.set',
      entityType: 'subject',
      entityId: subject._id,
      summary: `Assigned a teacher to ${subject.name}.`,
    });
    return null;
  },
});

export const myAssignments = query({
  args: {},
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    return ctx.db
      .query('teachingAssignments')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .collect();
  },
});

export const schemeSummary = query({
  args: { subjectId: v.id('subjects') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { subject } = await assertSubjectPermission(ctx, user._id, args.subjectId, 'view');
    const scheme = await ctx.db.get(subject.schemeId);
    if (!scheme) return null;
    const components = await ctx.db
      .query('assessmentComponents')
      .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
      .collect();
    const maxima = schemeMaxima(components);
    return {
      examScaleMax: scheme.examScaleMax,
      caMax: maxima.caMax,
      examRawMax: maxima.examRawMax,
      totalMax: maxima.caMax + scheme.examScaleMax,
    };
  },
});
