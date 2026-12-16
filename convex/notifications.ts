import { query } from './_generated/server';
import { getViewer } from './lib/authz';

/**
 * System-wide notice feed, derived from durable records rather than a separate
 * table. It covers every event a teacher needs to attend to:
 * - pending invitations addressed to the teacher
 * - pending Class Teacher handovers addressed to the teacher
 * - class messages sent by other members
 * - subject submissions made by another teacher in a class the teacher belongs to
 * - finalized results (subject or overall) in those classes
 */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    const items: {
      id: string;
      kind:
        | 'invitation'
        | 'handover'
        | 'message'
        | 'submission'
        | 'finalization'
        | 'subject-finalization';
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

    const handovers = await ctx.db
      .query('classTeacherHandovers')
      .withIndex('by_toUserId_status', (q) => q.eq('toUserId', user._id).eq('status', 'pending'))
      .collect();
    for (const handover of handovers) {
      const cls = await ctx.db.get(handover.classId);
      const from = await ctx.db.get(handover.fromUserId);
      items.push({
        id: `handover:${handover._id}`,
        kind: 'handover',
        title: `Class Teacher handover for ${cls?.name ?? 'a class'}`,
        detail: `${from?.name ?? 'A teacher'} asked you to take over as Class Teacher. Open Settings to accept or decline.`,
        route: '/settings',
        at: handover.initiatedAt,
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

      const messages = await ctx.db
        .query('messages')
        .withIndex('by_classId', (q) => q.eq('classId', cls._id))
        .order('desc')
        .take(30);
      for (const message of messages) {
        if (message.senderUserId === user._id) continue;
        const sender = await ctx.db.get(message.senderUserId);
        const preview =
          message.body.length > 120 ? `${message.body.slice(0, 117).trimEnd()}...` : message.body;
        items.push({
          id: `message:${message._id}`,
          kind: 'message',
          title: `New message in ${cls.name}`,
          detail: `${sender?.name ?? 'A teacher'}: ${preview}`,
          route: '/messages',
          at: message.createdAt,
        });
      }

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
        if (finalization.scope === 'overall') {
          items.push({
            id: `finalization:${finalization._id}:${finalization.finalizedAt}`,
            kind: 'finalization',
            title: `Overall results finalized in ${cls.name}`,
            detail: 'Marks are locked until an authorised teacher reopens them.',
            route: '/results',
            at: finalization.finalizedAt,
          });
        } else if (finalization.scope === 'subject' && finalization.subjectId) {
          const subject = await ctx.db.get(finalization.subjectId);
          items.push({
            id: `subject-finalization:${finalization._id}:${finalization.finalizedAt}`,
            kind: 'subject-finalization',
            title: `${subject?.name ?? 'A subject'} finalized in ${cls.name}`,
            detail: 'Marks for this subject are locked until an authorised teacher reopens them.',
            route: '/results',
            at: finalization.finalizedAt,
          });
        }
      }
    }

    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50);
  },
});
