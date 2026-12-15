import { v } from 'convex/values';
import { ConvexError } from 'convex/values';
import { mutation, query } from './_generated/server';
import { appError, getViewer, writeAudit } from './lib/authz';
import { nowIso } from './lib/defaults';
import { recomputeClassResults } from './lib/assessment';
import { applyWorkspace, buildWorkspace, parseWorkspace } from './lib/workspace';
import { decodeToken, firstPageToken, pullContext, readPage } from './lib/pull';
import type { MutationCtx } from './_generated/server';
import type { Id } from './_generated/dataModel';

const change = v.object({
  entityType: v.string(),
  entityId: v.string(),
  action: v.union(v.literal('create'), v.literal('update'), v.literal('delete')),
  summary: v.optional(v.string()),
});

async function metadataFor(ctx: MutationCtx, userId: Id<'users'>, clientId: string) {
  const existing = await ctx.db
    .query('syncMetadata')
    .withIndex('by_userId_clientId', (q) => q.eq('userId', userId).eq('clientId', clientId))
    .unique();
  if (existing) return existing;
  const now = nowIso();
  const id = await ctx.db.insert('syncMetadata', {
    userId,
    clientId,
    serverRevision: 0,
    createdAt: now,
    updatedAt: now,
  });
  return (await ctx.db.get(id))!;
}

/**
 * Idempotent, revision-checked workspace push.
 *
 * The browser is never trusted: the payload is parsed and cross-validated,
 * written to normalized tables, and all results are recomputed server-side
 * before the revision advances. A repeated operationId returns the original
 * acknowledgement and never applies twice.
 */
export const pushWorkspace = mutation({
  args: {
    clientId: v.string(),
    operationId: v.string(),
    baseRevision: v.number(),
    workspaceJson: v.string(),
    changes: v.array(change),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    if (!args.clientId.trim()) appError('VALIDATION', 'Client ID is required.');
    if (!args.operationId.trim()) appError('VALIDATION', 'Operation ID is required.');
    if (args.workspaceJson.length > 12_000_000) {
      appError('VALIDATION', 'The workspace payload is too large.');
    }
    if (args.changes.length > 10_000) appError('VALIDATION', 'Too many changes in one operation.');

    const duplicate = await ctx.db
      .query('syncOperations')
      .withIndex('by_userId_operationId', (q) =>
        q.eq('userId', user._id).eq('operationId', args.operationId),
      )
      .unique();
    if (duplicate) {
      return {
        duplicate: true,
        status: duplicate.status,
        serverRevision: duplicate.serverRevision,
        summary: null,
      };
    }

    const meta = await metadataFor(ctx, user._id, args.clientId);
    if (meta.serverRevision !== args.baseRevision) {
      throw new ConvexError({
        code: 'CONFLICT',
        message: `The cloud copy is at revision ${meta.serverRevision}, but this device started from ${args.baseRevision}. Pull or resolve the conflict before pushing.`,
        serverRevision: meta.serverRevision,
      });
    }

    const payload = parseWorkspace(args.workspaceJson);
    const summary = await applyWorkspace(ctx, user._id, payload);

    for (const cls of payload.classes) {
      const stored = await ctx.db
        .query('classes')
        .withIndex('by_ownerUserId_clientId', (q) =>
          q.eq('ownerUserId', user._id).eq('clientId', cls.id),
        )
        .unique();
      if (stored) await recomputeClassResults(ctx, stored._id);
    }

    const serverRevision = meta.serverRevision + 1;
    const appliedAt = nowIso();
    await ctx.db.patch(meta._id, {
      serverRevision,
      lastPushedAt: appliedAt,
      updatedAt: appliedAt,
    });
    await ctx.db.insert('syncOperations', {
      userId: user._id,
      operationId: args.operationId,
      entityType: 'workspace',
      entityId: args.clientId,
      action: 'push',
      baseRevision: args.baseRevision,
      changesJson: JSON.stringify(args.changes.slice(0, 1000)),
      status: 'applied',
      serverRevision,
      appliedAt,
    });
    await writeAudit(ctx, {
      actorUserId: user._id,
      action: 'sync.push',
      entityType: 'workspace',
      entityId: args.clientId,
      summary: `Applied ${args.changes.length} tracked change(s): ${summary.classes} class(es), ${summary.learners} learner(s), ${summary.subjects} subject(s), ${summary.marks} mark(s).`,
      operationId: args.operationId,
    });
    return { duplicate: false, status: 'applied', serverRevision, summary };
  },
});

/**
 * Legacy single-object pull. Kept for older installed clients only.
 * It cannot return a workspace whose `marks` record exceeds Convex's
 * 1024-field object limit. New clients use `pullWorkspacePage`.
 */
export const pullWorkspace = query({
  args: { clientId: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    return buildWorkspace(ctx, user._id, args.clientId);
  },
});

/**
 * One bounded page of the workspace. `token` is opaque to the client and
 * `snapshot` must be echoed after the first page. Every page is validated
 * against the same snapshot, so a change during pagination aborts the pull
 * instead of producing a mixed workspace.
 */
export const pullWorkspacePage = query({
  args: {
    clientId: v.string(),
    token: v.optional(v.union(v.string(), v.null())),
    snapshot: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const token = decodeToken(args.token) ?? firstPageToken();
    const context = await pullContext(ctx, user._id, args.clientId);
    if (args.snapshot && args.snapshot !== context.snapshot) {
      appError(
        'SNAPSHOT_STALE',
        'The school records changed while downloading. Your device data is unchanged; the download will restart.',
      );
    }
    return readPage(
      ctx,
      user._id,
      token,
      context.classes,
      context.settings,
      context.revision,
      context.snapshot,
    );
  },
});

export const syncState = query({
  args: { clientId: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const meta = await ctx.db
      .query('syncMetadata')
      .withIndex('by_userId_clientId', (q) =>
        q.eq('userId', user._id).eq('clientId', args.clientId),
      )
      .unique();
    return meta
      ? {
          serverRevision: meta.serverRevision,
          lastPushedAt: meta.lastPushedAt ?? null,
          lastPulledAt: meta.lastPulledAt ?? null,
        }
      : { serverRevision: 0, lastPushedAt: null, lastPulledAt: null };
  },
});

export const markPulled = mutation({
  args: { clientId: v.string(), serverRevision: v.number() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const meta = await metadataFor(ctx, user._id, args.clientId);
    await ctx.db.patch(meta._id, {
      lastPulledAt: nowIso(),
      serverRevision: Math.max(meta.serverRevision, args.serverRevision),
      updatedAt: nowIso(),
    });
    return null;
  },
});

/** Operations visible to the signed-in user, for the sync status panel. */
export const recentOperations = query({
  args: {},
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    const rows = await ctx.db
      .query('syncOperations')
      .withIndex('by_userId_status', (q) => q.eq('userId', user._id))
      .collect();
    return rows.sort((a, b) => b.appliedAt.localeCompare(a.appliedAt)).slice(0, 50);
  },
});
