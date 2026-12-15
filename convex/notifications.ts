import { query } from './_generated/server';
import { getViewer } from './lib/authz';

/**
 * System-wide notice feed, derived from durable records rather than a separate
 * table: pending invitations, submitted subjects and finalized results in
 * classes the teacher can see.
 */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    const items: {
      id: string;
      kind: 'invitation' | 'submission' | 'finalization';
      title: string;
      detail: string;
      route: string;
      at: string;
    }[] = [];

    const invitations = await ctx.db
      .query('invitations')
      .withIndex('by_invitedUserId', (q) => q.eq('invitedUserId', user._id))
      .collect();
    for (const invitation of invitations) {
      if (invitation.status !== 'pending') continue;
      const cls = await ctx.db.get(invitation.classId);
      const inviter = await ctx.db.get(invitation.invitedBy);
      items.push({
        id: `invitation:${invitation._id}`,
        kind: 'invitation',
        title: `Invitation to ${cls?.name ?? 'a class'}`,
        detail: `${inviter?.name ?? 'A teacher'} invited you as ${invitation.role}.`,
        route: '/settings',
        at: invitation.createdAt,
      });
    }

    const memberships = await ctx.db
      .query('classMemberships')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .collect();
    for (const membership of memberships) {
      if (membership.status !== 'active') continue;
      const cls = await ctx.db.get(membership.classId);
      if (!cls) continue;
      const submissions = await ctx.db
        .query('subjectSubmissions')
        .withIndex('by_classId', (q) => q.eq('classId', cls._id))
        .collect();
      for (const submission of submissions) {
        if (submission.state !== 'submitted' || !submission.submittedAt) continue;
        if (submission.submittedBy === user._id) continue;
        const subject = await ctx.db.get(submission.subjectId);
        const actor = submission.submittedBy ? await ctx.db.get(submission.submittedBy) : null;
        items.push({
          id: `submission:${submission._id}:${submission.revision}`,
          kind: 'submission',
          title: `${subject?.name ?? 'A subject'} was submitted`,
          detail: `${actor?.name ?? 'A teacher'} submitted results in ${cls.name}.`,
          route: '/marks',
          at: submission.submittedAt,
        });
      }
      const finalizations = await ctx.db
        .query('finalizations')
        .withIndex('by_classId_scope', (q) => q.eq('classId', cls._id))
        .collect();
      for (const finalization of finalizations) {
        if (finalization.reopenedAt) continue;
        if (finalization.scope !== 'overall') continue;
        items.push({
          id: `finalization:${finalization._id}:${finalization.finalizedAt}`,
          kind: 'finalization',
          title: `Overall results finalized in ${cls.name}`,
          detail: 'Marks are locked until an authorised teacher reopens them.',
          route: '/results',
          at: finalization.finalizedAt,
        });
      }
    }

    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
  },
});
