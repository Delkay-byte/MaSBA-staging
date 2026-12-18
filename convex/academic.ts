import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { appError, getViewer, writeAudit } from './lib/authz';
import { newOpaqueId, nowIso } from './lib/defaults';

export const createYear = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const name = args.name.trim();
    if (!name) appError('VALIDATION', 'Enter an academic year name.');
    const existingYears = await ctx.db
      .query('academicYears')
      .withIndex('by_ownerUserId', (q) => q.eq('ownerUserId', user._id))
      .collect();
    if (existingYears.some((year) => year.name.trim().toLowerCase() === name.toLowerCase())) {
      appError('VALIDATION', `An academic year named ${name} already exists.`);
    }
    const now = nowIso();
    const id = await ctx.db.insert('academicYears', {
      ownerUserId: user._id,
      clientId: newOpaqueId('year'),
      name,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    });
    await writeAudit(ctx, {
      actorUserId: user._id,
      action: 'academicYear.create',
      entityType: 'academicYear',
      entityId: id,
      summary: `Created academic year ${name}.`,
    });
    return id;
  },
});

export const createTerm = mutation({
  args: {
    academicYearId: v.id('academicYears'),
    name: v.string(),
    sequence: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const year = await ctx.db.get(args.academicYearId);
    if (!year || year.ownerUserId !== user._id) {
      appError('NOT_FOUND', 'Academic year not found or not accessible.');
    }
    const name = args.name.trim();
    if (!name) appError('VALIDATION', 'Enter a term name.');
    const existingTerms = await ctx.db
      .query('terms')
      .withIndex('by_academicYearId', (q) => q.eq('academicYearId', year._id))
      .collect();
    if (existingTerms.some((term) => term.name.trim().toLowerCase() === name.toLowerCase())) {
      appError('VALIDATION', `A term named ${name} already exists in this academic year.`);
    }
    const now = nowIso();
    const id = await ctx.db.insert('terms', {
      ownerUserId: user._id,
      clientId: newOpaqueId('term'),
      academicYearId: year._id,
      name,
      sequence: args.sequence ?? existingTerms.length + 1,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    });
    await writeAudit(ctx, {
      actorUserId: user._id,
      action: 'term.create',
      entityType: 'term',
      entityId: id,
      summary: `Created term ${name}.`,
    });
    return id;
  },
});

export const listStructure = query({
  args: {},
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    const years = await ctx.db
      .query('academicYears')
      .withIndex('by_ownerUserId', (q) => q.eq('ownerUserId', user._id))
      .collect();
    const terms = await ctx.db
      .query('terms')
      .withIndex('by_ownerUserId', (q) => q.eq('ownerUserId', user._id))
      .collect();
    return { years, terms };
  },
});

export const updateYear = mutation({
  args: { academicYearId: v.id('academicYears'), name: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const year = await ctx.db.get(args.academicYearId);
    if (!year || year.ownerUserId !== user._id) {
      appError('NOT_FOUND', 'Academic year not found or not accessible.');
    }
    const name = args.name.trim();
    if (!name) appError('VALIDATION', 'Enter an academic year name.');
    await ctx.db.patch(year._id, { name, updatedAt: nowIso(), revision: year.revision + 1 });
    return null;
  },
});

export const updateTerm = mutation({
  args: { termId: v.id('terms'), name: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const term = await ctx.db.get(args.termId);
    if (!term || term.ownerUserId !== user._id) {
      appError('NOT_FOUND', 'Term not found or not accessible.');
    }
    const name = args.name.trim();
    if (!name) appError('VALIDATION', 'Enter a term name.');
    await ctx.db.patch(term._id, { name, updatedAt: nowIso(), revision: term.revision + 1 });
    return null;
  },
});
