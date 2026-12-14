import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { ensureViewer, getViewer } from './lib/authz';
import { nowIso } from './lib/defaults';

export const bootstrap = mutation({
  args: {
    displayName: v.optional(v.string()),
    schoolName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, profile, settings } = await ensureViewer(ctx);
    const now = nowIso();
    if (args.displayName !== undefined || args.schoolName !== undefined) {
      await ctx.db.patch(profile._id, {
        displayName: args.displayName?.trim() || profile.displayName,
        schoolName: args.schoolName?.trim() ?? profile.schoolName,
        updatedAt: now,
      });
    }
    return {
      userId: user._id,
      displayName: args.displayName?.trim() || profile.displayName,
      schoolName: args.schoolName?.trim() ?? profile.schoolName,
      settings: {
        passThreshold: settings.passThreshold,
        overallWeighting: settings.overallWeighting,
        strengthThreshold: settings.strengthThreshold,
        supportThreshold: settings.supportThreshold,
        targetThreshold: settings.targetThreshold,
        lockTimeoutMinutes: settings.lockTimeoutMinutes,
      },
    };
  },
});

/** Returns null before the first bootstrap call, so the client can sign in. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const user = await ctx.db
      .query('users')
      .withIndex('by_tokenIdentifier', (q) => q.eq('tokenIdentifier', identity.tokenIdentifier))
      .unique();
    if (!user) return null;
    const profile = await ctx.db
      .query('teacherProfiles')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .unique();
    const settings = await ctx.db
      .query('teacherSettings')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .unique();
    return {
      userId: user._id,
      name: user.name ?? null,
      email: user.email ?? null,
      displayName: profile?.displayName ?? null,
      schoolName: profile?.schoolName ?? null,
      settings: settings
        ? {
            passThreshold: settings.passThreshold,
            overallWeighting: settings.overallWeighting,
            strengthThreshold: settings.strengthThreshold,
            supportThreshold: settings.supportThreshold,
            targetThreshold: settings.targetThreshold,
            lockTimeoutMinutes: settings.lockTimeoutMinutes,
          }
        : null,
    };
  },
});

export const updateProfile = mutation({
  args: { displayName: v.string(), schoolName: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const profile = await ctx.db
      .query('teacherProfiles')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .unique();
    if (!profile) throw new Error('Profile not found.');
    await ctx.db.patch(profile._id, {
      displayName: args.displayName.trim() || profile.displayName,
      schoolName: args.schoolName.trim(),
      updatedAt: nowIso(),
    });
    return null;
  },
});

export const updateSettings = mutation({
  args: {
    passThreshold: v.optional(v.union(v.number(), v.null())),
    overallWeighting: v.optional(v.union(v.literal('equal'), v.literal('custom'))),
    subjectWeights: v.optional(v.record(v.string(), v.number())),
    strengthThreshold: v.optional(v.number()),
    supportThreshold: v.optional(v.number()),
    targetThreshold: v.optional(v.number()),
    lockTimeoutMinutes: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const settings = await ctx.db
      .query('teacherSettings')
      .withIndex('by_userId', (q) => q.eq('userId', user._id))
      .unique();
    if (!settings) throw new Error('Settings not found.');
    if (args.passThreshold !== undefined && args.passThreshold !== null) {
      if (!(args.passThreshold >= 0 && args.passThreshold <= 100)) {
        throw new Error('The pass threshold must be between 0 and 100.');
      }
    }
    for (const threshold of [args.strengthThreshold, args.supportThreshold, args.targetThreshold]) {
      if (threshold !== undefined && !(threshold >= 0 && threshold <= 100)) {
        throw new Error('Performance thresholds must be between 0 and 100.');
      }
    }
    if (
      args.lockTimeoutMinutes !== undefined &&
      !(args.lockTimeoutMinutes >= 1 && args.lockTimeoutMinutes <= 240)
    ) {
      throw new Error('The lock timeout must be between 1 and 240 minutes.');
    }
    const {
      passThreshold,
      overallWeighting,
      subjectWeights,
      strengthThreshold,
      supportThreshold,
      targetThreshold,
      lockTimeoutMinutes,
    } = args;
    await ctx.db.patch(settings._id, {
      ...(passThreshold !== undefined ? { passThreshold } : {}),
      ...(overallWeighting !== undefined ? { overallWeighting } : {}),
      ...(subjectWeights !== undefined ? { subjectWeights } : {}),
      ...(strengthThreshold !== undefined ? { strengthThreshold } : {}),
      ...(supportThreshold !== undefined ? { supportThreshold } : {}),
      ...(targetThreshold !== undefined ? { targetThreshold } : {}),
      ...(lockTimeoutMinutes !== undefined ? { lockTimeoutMinutes } : {}),
      updatedAt: nowIso(),
    });
    return null;
  },
});
