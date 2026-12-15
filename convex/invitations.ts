import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { appError, assertClassPermission, classRole, getViewer, writeAudit } from './lib/authz';
import { nowIso } from './lib/defaults';

const inviteRole = v.union(v.literal('subject_teacher'), v.literal('viewer'));

const permissionInput = v.object({
  view: v.boolean(),
  enterMarks: v.boolean(),
  edit: v.boolean(),
  finalize: v.boolean(),
});

export const invite = mutation({
  args: {
    classId: v.id('classes'),
    email: v.string(),
    role: inviteRole,
    permissions: permissionInput,
    note: v.optional(v.string()),
    expiresInDays: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls, membership } = await assertClassPermission(
      ctx,
      user._id,
      args.classId,
      'finalize',
    );
    if (classRole(membership.role) !== 'class_teacher') {
      appError('FORBIDDEN', 'Only the Class Teacher can invite another teacher.');
    }
    const email = args.email.trim().toLowerCase();
    if (!email || !email.includes('@')) appError('VALIDATION', 'Enter a valid email address.');
    const target = (await ctx.db.query('users').collect()).find(
      (candidate) => candidate.email?.toLowerCase() === email,
    );
    if (!target) {
      appError(
        'NOT_FOUND',
        'That person has not signed in to MaSBA yet. Ask them to sign in once, then invite them.',
      );
    }
    if (target._id === user._id) appError('VALIDATION', 'You already own this class.');
    const existingMembership = await ctx.db
      .query('classMemberships')
      .withIndex('by_classId_userId', (q) => q.eq('classId', cls._id).eq('userId', target._id))
      .unique();
    if (existingMembership?.status === 'active') {
      appError('DUPLICATE', 'That person is already a member of this class.');
    }
    const pending = await ctx.db
      .query('invitations')
      .withIndex('by_classId_invitedUserId', (q) =>
        q.eq('classId', cls._id).eq('invitedUserId', target._id),
      )
      .collect();
    if (pending.some((invitation) => invitation.status === 'pending')) {
      appError('DUPLICATE', 'An invitation is already pending for that person.');
    }
    const now = nowIso();
    const days = Math.min(Math.max(args.expiresInDays ?? 14, 1), 30);
    const id = await ctx.db.insert('invitations', {
      classId: cls._id,
      invitedUserId: target._id,
      invitedBy: user._id,
      role: args.role,
      permissions: args.permissions,
      status: 'pending',
      note: args.note?.trim(),
      expiresAt: new Date(Date.now() + days * 86_400_000).toISOString(),
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'membership.invite',
      entityType: 'invitation',
      entityId: id,
      summary: `Invited ${email} as ${args.role}.`,
    });
    return id;
  },
});

export const accept = mutation({
  args: { invitationId: v.id('invitations') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const invitation = await ctx.db.get(args.invitationId);
    if (!invitation || invitation.invitedUserId !== user._id) {
      appError('NOT_FOUND', 'Invitation not found.');
    }
    if (invitation.status !== 'pending')
      appError('VALIDATION', 'This invitation is no longer pending.');
    if (invitation.expiresAt < nowIso()) {
      await ctx.db.patch(invitation._id, { status: 'expired', updatedAt: nowIso() });
      appError('VALIDATION', 'This invitation has expired. Ask for a new one.');
    }
    const existing = await ctx.db
      .query('classMemberships')
      .withIndex('by_classId_userId', (q) =>
        q.eq('classId', invitation.classId).eq('userId', user._id),
      )
      .unique();
    if (existing?.status === 'active') appError('DUPLICATE', 'You are already a member.');
    const now = nowIso();
    if (existing) {
      await ctx.db.patch(existing._id, {
        role: invitation.role,
        permissions: invitation.permissions,
        status: 'active',
        acceptedAt: now,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert('classMemberships', {
        classId: invitation.classId,
        userId: user._id,
        role: invitation.role,
        permissions: invitation.permissions,
        status: 'active',
        invitedBy: invitation.invitedBy,
        invitedAt: invitation.createdAt,
        acceptedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    }
    await ctx.db.patch(invitation._id, { status: 'accepted', updatedAt: now });
    await writeAudit(ctx, {
      classId: invitation.classId,
      actorUserId: user._id,
      action: 'membership.accept',
      entityType: 'invitation',
      entityId: invitation._id,
      summary: 'Accepted a class invitation.',
    });
    return invitation.classId;
  },
});

export const decline = mutation({
  args: { invitationId: v.id('invitations') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const invitation = await ctx.db.get(args.invitationId);
    if (!invitation || invitation.invitedUserId !== user._id) {
      appError('NOT_FOUND', 'Invitation not found.');
    }
    if (invitation.status !== 'pending')
      appError('VALIDATION', 'This invitation is no longer pending.');
    await ctx.db.patch(invitation._id, { status: 'declined', updatedAt: nowIso() });
    return null;
  },
});

export const revoke = mutation({
  args: { invitationId: v.id('invitations') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const invitation = await ctx.db.get(args.invitationId);
    if (!invitation) appError('NOT_FOUND', 'Invitation not found.');
    const { membership } = await assertClassPermission(
      ctx,
      user._id,
      invitation.classId,
      'finalize',
    );
    if (classRole(membership.role) !== 'class_teacher')
      appError('FORBIDDEN', 'Only the Class Teacher can revoke an invitation.');
    if (invitation.status !== 'pending')
      appError('VALIDATION', 'This invitation is no longer pending.');
    await ctx.db.patch(invitation._id, { status: 'revoked', updatedAt: nowIso() });
    return null;
  },
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    const invitations = await ctx.db
      .query('invitations')
      .withIndex('by_invitedUserId', (q) => q.eq('invitedUserId', user._id))
      .collect();
    const pending = invitations.filter((invitation) => invitation.status === 'pending');
    const rows = [];
    for (const invitation of pending) {
      const cls = await ctx.db.get(invitation.classId);
      const inviter = await ctx.db.get(invitation.invitedBy);
      rows.push({
        ...invitation,
        className: cls?.name ?? 'Class',
        inviterName: inviter?.name ?? 'A teacher',
      });
    }
    return rows;
  },
});

export const listMembers = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const memberships = await ctx.db
      .query('classMemberships')
      .withIndex('by_classId_userId', (q) => q.eq('classId', args.classId))
      .collect();
    const rows = [];
    for (const membership of memberships) {
      const member = await ctx.db.get(membership.userId);
      rows.push({
        ...membership,
        name: member?.name ?? 'Teacher',
        email: member?.email ?? '',
      });
    }
    return rows;
  },
});
