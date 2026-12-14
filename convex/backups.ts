import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { getViewer, writeAudit } from './lib/authz';
import { nowIso } from './lib/defaults';

export const record = mutation({
  args: {
    fileName: v.string(),
    driveFileId: v.optional(v.string()),
    sizeBytes: v.number(),
    checksum: v.string(),
    note: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    if (!args.fileName.trim()) throw new Error('File name is required.');
    if (!(args.sizeBytes >= 0)) throw new Error('File size is invalid.');
    if (!/^[a-f0-9]{64}$/i.test(args.checksum)) throw new Error('Checksum is invalid.');
    const id = await ctx.db.insert('backupRecords', {
      userId: user._id,
      fileName: args.fileName.trim(),
      driveFileId: args.driveFileId,
      sizeBytes: args.sizeBytes,
      checksum: args.checksum.toLowerCase(),
      note: args.note.trim(),
      createdAt: nowIso(),
    });
    await writeAudit(ctx, {
      actorUserId: user._id,
      action: 'backup.record',
      entityType: 'backup',
      entityId: id,
      summary: `Recorded backup ${args.fileName}.`,
    });
    return id;
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    const rows = await ctx.db
      .query('backupRecords')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .collect();
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
});
