import { v } from 'convex/values';
import { mutation } from './_generated/server';
import { appError, getViewer } from './lib/authz';
import { nowIso } from './lib/defaults';
import { validateAdmissionPrefix, validateDateKey } from './lib/admissionNumbers';

/**
 * Reserves one or more school admission numbers with format
 * PREFIX-YYYYMMDD-0001. Convex mutations are serializable, so concurrent
 * reservations from different devices receive distinct sequences.
 */
export const reserve = mutation({
  args: {
    prefix: v.string(),
    dateKey: v.string(),
    count: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const prefixIssue = validateAdmissionPrefix(args.prefix);
    if (prefixIssue) appError('VALIDATION', prefixIssue);
    const dateIssue = validateDateKey(args.dateKey);
    if (dateIssue) appError('VALIDATION', dateIssue);
    const count = args.count ?? 1;
    if (!Number.isInteger(count) || count < 1 || count > 500) {
      appError('VALIDATION', 'Reserve between 1 and 500 admission numbers.');
    }
    const prefix = args.prefix.trim().toUpperCase();
    const dateKey = args.dateKey;
    const existing = await ctx.db
      .query('admissionSequences')
      .withIndex('by_ownerUserId_prefix_dateKey', (q) =>
        q.eq('ownerUserId', user._id).eq('prefix', prefix).eq('dateKey', dateKey),
      )
      .unique();
    const start = existing?.lastSequence ?? 0;
    const now = nowIso();
    const admissionNumbers: string[] = [];
    let sequence = start;
    let guard = 0;
    while (admissionNumbers.length < count) {
      sequence += 1;
      guard += 1;
      if (guard > count * 1000 + 5000) {
        appError('VALIDATION', 'Could not reserve an unused admission number sequence.');
      }
      const candidate = `${prefix}-${dateKey}-${String(sequence).padStart(4, '0')}`;
      const conflict = await ctx.db
        .query('admissionNumbers')
        .withIndex('by_ownerUserId_normalizedValue', (q) =>
          q.eq('ownerUserId', user._id).eq('normalizedValue', candidate.toUpperCase()),
        )
        .first();
      if (conflict) continue;
      admissionNumbers.push(candidate);
    }
    if (existing) {
      await ctx.db.patch(existing._id, { lastSequence: sequence, updatedAt: now });
    } else {
      await ctx.db.insert('admissionSequences', {
        ownerUserId: user._id,
        prefix,
        dateKey,
        lastSequence: sequence,
        updatedAt: now,
      });
    }
    return {
      admissionNumbers,
      prefix,
      dateKey,
      firstSequence: start + 1,
      lastSequence: sequence,
    };
  },
});
