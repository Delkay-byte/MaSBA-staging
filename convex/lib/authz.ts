import { ConvexError } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';

export type Permission = 'view' | 'enterMarks' | 'edit' | 'finalize';
export type ClassRole = 'class_teacher' | 'subject_teacher' | 'viewer';

/** Narrows a stored membership role to the Class Teacher model. */
export function classRole(role: string): ClassRole {
  if (role === 'class_teacher') return 'class_teacher';
  if (role === 'subject_teacher') return 'subject_teacher';
  return 'viewer';
}

type AnyCtx = QueryCtx | MutationCtx;

export function appError(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

export async function requireIdentity(ctx: AnyCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) appError('UNAUTHENTICATED', 'Sign in to continue.');
  return identity;
}

export async function getViewer(ctx: AnyCtx): Promise<Doc<'users'>> {
  const identity = await requireIdentity(ctx);
  const user = await ctx.db
    .query('users')
    .withIndex('by_tokenIdentifier', (q) => q.eq('tokenIdentifier', identity.tokenIdentifier))
    .unique();
  if (!user) appError('UNAUTHENTICATED', 'User record not found. Sign in again.');
  return user;
}

/** Mutation-only: creates the user, profile and settings on first sign-in. */
export async function ensureViewer(ctx: MutationCtx) {
  const identity = await requireIdentity(ctx);
  const now = new Date().toISOString();
  let user = await ctx.db
    .query('users')
    .withIndex('by_tokenIdentifier', (q) => q.eq('tokenIdentifier', identity.tokenIdentifier))
    .unique();
  if (!user) {
    const userId = await ctx.db.insert('users', {
      tokenIdentifier: identity.tokenIdentifier,
      issuer: identity.issuer,
      subject: identity.subject,
      name: identity.name,
      email: identity.email,
      createdAt: now,
      updatedAt: now,
    });
    user = (await ctx.db.get(userId))!;
  }
  let profile = await ctx.db
    .query('teacherProfiles')
    .withIndex('by_userId', (q) => q.eq('userId', user._id))
    .unique();
  if (!profile) {
    const id = await ctx.db.insert('teacherProfiles', {
      userId: user._id,
      displayName: identity.name ?? 'Teacher',
      schoolName: '',
      createdAt: now,
      updatedAt: now,
    });
    profile = (await ctx.db.get(id))!;
  }
  let settings = await ctx.db
    .query('teacherSettings')
    .withIndex('by_userId', (q) => q.eq('userId', user._id))
    .unique();
  if (!settings) {
    const id = await ctx.db.insert('teacherSettings', {
      userId: user._id,
      passThreshold: null,
      overallWeighting: 'equal',
      subjectWeights: {},
      strengthThreshold: 70,
      supportThreshold: 40,
      targetThreshold: 60,
      lockTimeoutMinutes: 15,
      createdAt: now,
      updatedAt: now,
    });
    settings = (await ctx.db.get(id))!;
  }
  return { user, profile, settings };
}

export interface ClassAccess {
  cls: Doc<'classes'>;
  membership: Doc<'classMemberships'>;
}

/**
 * Denies by default. A missing class and a class the caller cannot access give
 * the same error, so IDs cannot be probed for existence.
 */
export async function assertClassPermission(
  ctx: AnyCtx,
  userId: Id<'users'>,
  classId: Id<'classes'>,
  permission: Permission,
): Promise<ClassAccess> {
  const cls = await ctx.db.get(classId);
  if (!cls) appError('NOT_FOUND', 'Class not found or not accessible.');
  const membership = await ctx.db
    .query('classMemberships')
    .withIndex('by_classId_userId', (q) => q.eq('classId', classId).eq('userId', userId))
    .unique();
  if (!membership || membership.status !== 'active') {
    appError('NOT_FOUND', 'Class not found or not accessible.');
  }
  if (classRole(membership.role) !== 'class_teacher' && !membership.permissions[permission]) {
    appError('FORBIDDEN', `You do not have ${permission} permission for this class.`);
  }
  return { cls, membership };
}

export async function assertSubjectPermission(
  ctx: AnyCtx,
  userId: Id<'users'>,
  subjectId: Id<'subjects'>,
  permission: Permission,
): Promise<{ subject: Doc<'subjects'>; cls: Doc<'classes'>; membership: Doc<'classMemberships'> }> {
  const subject = await ctx.db.get(subjectId);
  if (!subject) appError('NOT_FOUND', 'Subject not found or not accessible.');
  const { cls, membership } = await assertClassPermission(ctx, userId, subject.classId, 'view');
  if (classRole(membership.role) === 'class_teacher') return { subject, cls, membership };

  const assignment = await ctx.db
    .query('teachingAssignments')
    .withIndex('by_subjectId_userId', (q) => q.eq('subjectId', subjectId).eq('userId', userId))
    .unique();
  if (!assignment) {
    appError('FORBIDDEN', 'You are not assigned to this subject.');
  }
  if (permission === 'enterMarks' && !assignment.canEnterMarks) {
    appError('FORBIDDEN', 'You cannot enter marks for this subject.');
  }
  if (permission === 'finalize' && !assignment.canFinalize) {
    appError('FORBIDDEN', 'You cannot finalize results for this subject.');
  }
  if (!membership.permissions[permission]) {
    appError('FORBIDDEN', `You do not have ${permission} permission for this class.`);
  }
  return { subject, cls, membership };
}

export async function assertLearnerAccess(
  ctx: AnyCtx,
  userId: Id<'users'>,
  learnerId: Id<'learners'>,
  permission: Permission,
): Promise<{ learner: Doc<'learners'>; cls: Doc<'classes'> }> {
  const learner = await ctx.db.get(learnerId);
  if (!learner) appError('NOT_FOUND', 'Learner not found or not accessible.');
  const { cls } = await assertClassPermission(ctx, userId, learner.classId, permission);
  return { learner, cls };
}

export async function writeAudit(
  ctx: MutationCtx,
  entry: {
    classId?: Id<'classes'>;
    actorUserId: Id<'users'>;
    action: string;
    entityType: string;
    entityId: string;
    summary: string;
    changedFields?: string[];
    detailsJson?: string;
    operationId?: string;
  },
): Promise<void> {
  await ctx.db.insert('auditRecords', {
    ...entry,
    at: new Date().toISOString(),
  });
}
