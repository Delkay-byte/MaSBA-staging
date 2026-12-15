import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { appError, assertClassPermission, getViewer, writeAudit } from './lib/authz';
import { nowIso } from './lib/defaults';

const MAX_BODY = 2000;
const PAGE = 100;

function cleanBody(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) appError('VALIDATION', 'Write a message first.');
  if (trimmed.length > MAX_BODY) appError('VALIDATION', 'The message is too long.');
  return trimmed;
}

/** Class-scoped chat for the teachers who share a class. */
export const send = mutation({
  args: { classId: v.id('classes'), body: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls } = await assertClassPermission(ctx, user._id, args.classId, 'view');
    const body = cleanBody(args.body);
    const id = await ctx.db.insert('messages', {
      classId: cls._id,
      senderUserId: user._id,
      body,
      createdAt: nowIso(),
    });
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'message.send',
      entityType: 'message',
      entityId: id,
      summary: 'Sent a message in the class conversation.',
    });
    return id;
  },
});

export const list = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const { cls } = await assertClassPermission(ctx, user._id, args.classId, 'view');
    const rows = await ctx.db
      .query('messages')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .order('desc')
      .take(PAGE);
    const result = [];
    for (const row of rows.reverse()) {
      const sender = await ctx.db.get(row.senderUserId);
      result.push({
        id: row._id,
        body: row.body,
        createdAt: row.createdAt,
        senderUserId: row.senderUserId,
        senderName: sender?.name ?? 'Teacher',
        mine: row.senderUserId === user._id,
      });
    }
    return result;
  },
});
