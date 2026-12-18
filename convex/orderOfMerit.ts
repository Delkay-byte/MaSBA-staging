import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import type { MutationCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { appError, assertClassPermission, getViewer, writeAudit } from './lib/authz';
import { nowIso } from './lib/defaults';
import { computeOverallResults } from './lib/assessment';
import {
  ORDER_OF_MERIT_TEMPLATE_VERSION,
  isValidIsoDate,
  normalizeStoredSha256,
  validateOrderOfMeritSnapshot,
} from './lib/officialDocuments';

const SNAPSHOT_LIMIT = 1_000_000;

async function requireClassTeacher(ctx: MutationCtx, classId: Id<'classes'>) {
  const user = await getViewer(ctx);
  const { cls, membership } = await assertClassPermission(ctx, user._id, classId, 'finalize');
  if (membership.role !== 'class_teacher') {
    appError('FORBIDDEN', 'Only the Class Teacher can issue the official Order of Merit.');
  }
  return { user, cls };
}

async function checksumBytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function checksum(text: string): Promise<string> {
  return checksumBytes(new TextEncoder().encode(text));
}

const PDF_MAX_BYTES = 20 * 1024 * 1024;

async function verifyStoredPdf(
  ctx: MutationCtx,
  storageId: Id<'_storage'>,
  expectedChecksum: string,
): Promise<{ sizeBytes: number; checksum: string }> {
  const blob = await ctx.storage.get(storageId);
  if (!blob) {
    appError(
      'VALIDATION',
      'The PDF artifact was not uploaded. Upload the exact PDF before issuing.',
    );
  }
  if (blob.size === 0 || blob.size > PDF_MAX_BYTES) {
    appError('VALIDATION', 'The PDF artifact size is outside the accepted range.');
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') {
    appError('VALIDATION', 'The uploaded artifact is not a valid PDF document.');
  }
  const digest = await checksumBytes(bytes);
  if (digest !== expectedChecksum.trim().toLowerCase()) {
    appError('VALIDATION', 'The uploaded PDF checksum does not match the generated PDF.');
  }
  return { sizeBytes: bytes.length, checksum: digest };
}

/**
 * Official issue is gated on the same canonical results the application
 * finalizes. A draft preview never reaches this mutation.
 */
async function assertOfficialReady(ctx: MutationCtx, cls: Doc<'classes'>) {
  const overall = await computeOverallResults(ctx, cls._id);
  if (!overall.finalReady) {
    appError(
      'VALIDATION',
      overall.blockingReason === 'fewer-than-two-subjects'
        ? 'Overall results need at least two required subjects with results.'
        : 'Every learner needs complete results for all required subjects.',
    );
  }
  const finalizations = await ctx.db
    .query('finalizations')
    .withIndex('by_classId_scope', (q) => q.eq('classId', cls._id))
    .collect();
  if (!finalizations.some((row) => row.scope === 'overall' && !row.reopenedAt)) {
    appError('VALIDATION', 'Finalize the overall class results before issuing the Order of Merit.');
  }
  const subjects = await ctx.db
    .query('subjects')
    .withIndex('by_classId', (q) => q.eq('classId', cls._id))
    .collect();
  const unfinalized = subjects
    .filter((subject) => subject.includeInOverall)
    .filter(
      (subject) =>
        !finalizations.some(
          (row) => row.scope === 'subject' && row.subjectId === subject._id && !row.reopenedAt,
        ),
    )
    .map((subject) => subject.name);
  if (unfinalized.length > 0) {
    appError('VALIDATION', `Finalize subject results first: ${unfinalized.join(', ')}.`);
  }
}

/** Authorized short-lived upload URL for an official Order of Merit PDF artifact. */
export const generateOrderOfMeritPdfUploadUrl = mutation({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    await requireClassTeacher(ctx, args.classId);
    return ctx.storage.generateUploadUrl();
  },
});

/** Immutable official issue with its exact PDF artifact. Corrections create a new version. */
export const issueOrderOfMerit = mutation({
  args: {
    classId: v.id('classes'),
    termId: v.id('terms'),
    issueDate: v.string(),
    snapshotJson: v.string(),
    templateVersion: v.string(),
    resultSignature: v.string(),
    pdfStorageId: v.id('_storage'),
    pdfChecksum: v.string(),
    previousIssueId: v.optional(v.string()),
    reason: v.optional(v.string()),
    operationId: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, cls } = await requireClassTeacher(ctx, args.classId);
    if (cls.termId !== args.termId) {
      appError('VALIDATION', 'The term does not belong to this class.');
    }
    if (!isValidIsoDate(args.issueDate)) {
      appError('VALIDATION', 'Enter a valid issue date.');
    }
    if (args.snapshotJson.length > SNAPSHOT_LIMIT) {
      appError('VALIDATION', 'Order of Merit snapshot is too large.');
    }
    if (!args.templateVersion.trim() || !args.resultSignature.trim()) {
      appError('VALIDATION', 'The Order of Merit snapshot is missing its version details.');
    }
    if (args.templateVersion !== ORDER_OF_MERIT_TEMPLATE_VERSION) {
      appError('VALIDATION', 'The Order of Merit template version is not recognised.');
    }
    await assertOfficialReady(ctx, cls);

    const priorAudit = (
      await ctx.db
        .query('auditRecords')
        .withIndex('by_classId', (q) => q.eq('classId', args.classId))
        .collect()
    ).find(
      (row) =>
        row.operationId === args.operationId &&
        (row.action === 'orderOfMerit.issue' || row.action === 'orderOfMerit.reissue'),
    );
    if (priorAudit) {
      const applied = await ctx.db.get(priorAudit.entityId as Id<'orderOfMeritIssues'>);
      if (applied) {
        return {
          duplicate: true,
          issueId: applied.issueId,
          version: applied.version,
          checksum: applied.checksum,
          pdfChecksum: applied.pdfChecksum ?? '',
          issuedAt: applied.issuedAt,
        };
      }
    }
    await validateOrderOfMeritSnapshot(ctx, {
      classId: args.classId,
      termId: args.termId,
      issueDate: args.issueDate,
      snapshotJson: args.snapshotJson,
      templateVersion: args.templateVersion,
      resultSignature: args.resultSignature,
    });
    const pdf = await verifyStoredPdf(ctx, args.pdfStorageId, args.pdfChecksum);

    const siblings = await ctx.db
      .query('orderOfMeritIssues')
      .withIndex('by_classId_termId', (q) =>
        q.eq('classId', args.classId).eq('termId', args.termId),
      )
      .collect();

    if (args.previousIssueId) {
      const previous = siblings.find((row) => row.issueId === args.previousIssueId);
      if (!previous || !args.reason?.trim()) {
        appError(
          'VALIDATION',
          'A reissue requires a reason and an existing Order of Merit of this class and term.',
        );
      }
    }

    const at = nowIso();
    const digest = await checksum(args.snapshotJson);
    const issueId = `oom_${crypto.randomUUID()}`;
    const version = siblings.reduce((max, row) => Math.max(max, row.version), 0) + 1;
    const id = await ctx.db.insert('orderOfMeritIssues', {
      classId: args.classId,
      termId: args.termId,
      issueId,
      version,
      previousIssueId: args.previousIssueId,
      state: 'issued',
      issueDate: args.issueDate,
      snapshotJson: args.snapshotJson,
      checksum: digest,
      templateVersion: args.templateVersion,
      resultSignature: args.resultSignature,
      reason: args.reason?.trim() || undefined,
      pdfStorageId: args.pdfStorageId,
      pdfChecksum: pdf.checksum,
      pdfSizeBytes: pdf.sizeBytes,
      issuedBy: user._id,
      issuedAt: at,
    });
    await writeAudit(ctx, {
      classId: args.classId,
      actorUserId: user._id,
      action: args.previousIssueId ? 'orderOfMerit.reissue' : 'orderOfMerit.issue',
      entityType: 'orderOfMeritIssue',
      entityId: id,
      summary: `Order of Merit version ${version} issued for ${cls.name}.`,
      operationId: args.operationId,
    });
    return {
      duplicate: false,
      issueId,
      version,
      checksum: digest,
      pdfChecksum: pdf.checksum,
      issuedAt: at,
    };
  },
});

/** Authorized retrieval of the exact stored PDF for an issued Order of Merit version. */
export const issuedOrderOfMeritPdf = query({
  args: { issueId: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const row = await ctx.db
      .query('orderOfMeritIssues')
      .withIndex('by_issueId', (q) => q.eq('issueId', args.issueId))
      .unique();
    if (!row) appError('NOT_FOUND', 'Issued Order of Merit not found.');
    await assertClassPermission(ctx, user._id, row.classId, 'view');
    if ((await checksum(row.snapshotJson)) !== row.checksum) {
      appError('INTEGRITY', 'This issued Order of Merit does not match its recorded checksum.');
    }
    if (!row.pdfStorageId || !row.pdfChecksum) {
      appError('INTEGRITY', 'This issued Order of Merit has no stored PDF artifact.');
    }
    const meta = await ctx.db.system.get(row.pdfStorageId);
    if (!meta) appError('INTEGRITY', 'The stored PDF artifact is missing.');
    if (normalizeStoredSha256(meta.sha256) !== row.pdfChecksum.toLowerCase()) {
      appError('INTEGRITY', 'The stored PDF artifact does not match its recorded checksum.');
    }
    const url = await ctx.storage.getUrl(row.pdfStorageId);
    if (!url) appError('INTEGRITY', 'The stored PDF artifact is not available.');
    return {
      issueId: row.issueId,
      version: row.version,
      checksum: row.pdfChecksum,
      sizeBytes: meta.size,
      issuedAt: row.issuedAt,
      url,
    };
  },
});

/** Class members can read issued documents; the snapshot is verified on read. */
export const listOrderOfMerit = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const rows = await ctx.db
      .query('orderOfMeritIssues')
      .withIndex('by_classId_termId', (q) => q.eq('classId', args.classId))
      .collect();
    const sorted = rows.sort((a, b) => a.version - b.version);
    const result = [];
    for (const row of sorted) {
      if ((await checksum(row.snapshotJson)) !== row.checksum) {
        appError('INTEGRITY', 'An issued Order of Merit does not match its recorded checksum.');
      }
      const issuer = await ctx.db.get(row.issuedBy);
      result.push({
        issueId: row.issueId,
        version: row.version,
        previousIssueId: row.previousIssueId ?? null,
        classId: row.classId,
        termId: row.termId,
        issueDate: row.issueDate,
        snapshotJson: row.snapshotJson,
        checksum: row.checksum,
        pdfChecksum: row.pdfChecksum ?? null,
        templateVersion: row.templateVersion,
        resultSignature: row.resultSignature,
        reason: row.reason ?? null,
        issuedAt: row.issuedAt,
        issuedBy: issuer?.name ?? 'Class Teacher',
      });
    }
    return result;
  },
});
