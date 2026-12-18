import { v } from 'convex/values';
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import {
  appError,
  assertClassPermission,
  assertSubjectPermission,
  classRole,
  getViewer,
  writeAudit,
} from './lib/authz';
import { nowIso } from './lib/defaults';
import { isBasicOneToNine, isOwopSubjectName } from './lib/owop';

const SIGNATURE_MAX_BYTES = 512 * 1024;
const PDF_MAX_BYTES = 5 * 1024 * 1024;
const PDF_CHUNK_BYTES = 180_000;
const FIELDS_LIMIT = 20_000;

type Ctx = QueryCtx | MutationCtx;

async function resolveClass(
  ctx: Ctx,
  userId: Id<'users'>,
  classRef: string,
): Promise<Doc<'classes'>> {
  try {
    const direct = await ctx.db.get(classRef as Id<'classes'>);
    if (direct) {
      if (direct.ownerUserId === userId) return direct;
      const membership = await ctx.db
        .query('classMemberships')
        .withIndex('by_classId_userId', (q) => q.eq('classId', direct._id).eq('userId', userId))
        .unique();
      if (membership && membership.status === 'active') return direct;
    }
  } catch {
    // Not a Convex document ID; try the workspace client ID below.
  }
  const owned = await ctx.db
    .query('classes')
    .withIndex('by_ownerUserId_clientId', (q) =>
      q.eq('ownerUserId', userId).eq('clientId', classRef),
    )
    .unique();
  if (owned) return owned;
  const memberships = await ctx.db
    .query('classMemberships')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .collect();
  for (const membership of memberships) {
    if (membership.status !== 'active') continue;
    const cls = await ctx.db.get(membership.classId);
    if (cls && cls.clientId === classRef) return cls;
  }
  appError('NOT_FOUND', 'Class not found or not accessible.');
}

async function resolveTerm(ctx: Ctx, cls: Doc<'classes'>, termRef: string): Promise<Doc<'terms'>> {
  const term = await ctx.db.get(cls.termId);
  if (!term) appError('NOT_FOUND', 'Term not found for this class.');
  if (termRef === term._id || termRef === term.clientId) return term;
  const candidate = await ctx.db
    .query('terms')
    .withIndex('by_clientId', (q) => q.eq('clientId', termRef))
    .unique();
  if (candidate && candidate._id === term._id) return term;
  appError('VALIDATION', 'The term does not match the class.');
}

async function resolveLearner(
  ctx: Ctx,
  cls: Doc<'classes'>,
  learnerRef: string,
): Promise<Doc<'learners'>> {
  let learner: Doc<'learners'> | null = null;
  try {
    learner = await ctx.db.get(learnerRef as Id<'learners'>);
  } catch {
    learner = null;
  }
  if (!learner) {
    learner = await ctx.db
      .query('learners')
      .withIndex('by_classId_clientId', (q) => q.eq('classId', cls._id).eq('clientId', learnerRef))
      .unique();
  }
  if (!learner || learner.classId !== cls._id) {
    appError('NOT_FOUND', 'Learner not found in this class.');
  }
  return learner;
}

async function resolveSubject(
  ctx: Ctx,
  cls: Doc<'classes'>,
  subjectRef: string,
): Promise<Doc<'subjects'>> {
  let subject: Doc<'subjects'> | null = null;
  try {
    subject = await ctx.db.get(subjectRef as Id<'subjects'>);
  } catch {
    subject = null;
  }
  if (!subject) {
    subject = await ctx.db
      .query('subjects')
      .withIndex('by_classId_clientId', (q) => q.eq('classId', cls._id).eq('clientId', subjectRef))
      .unique();
  }
  if (!subject || subject.classId !== cls._id) {
    appError('NOT_FOUND', 'Subject not found in this class.');
  }
  return subject;
}

async function requireClassTeacher(ctx: MutationCtx, classRef: string) {
  const user = await getViewer(ctx);
  const cls = await resolveClass(ctx, user._id, classRef);
  const { membership } = await assertClassPermission(ctx, user._id, cls._id, 'enterMarks');
  if (classRole(membership.role) !== 'class_teacher') {
    appError('FORBIDDEN', 'Only the Class Teacher can manage official reports.');
  }
  return { user, cls };
}

async function checksum(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function bytesChecksum(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function decodeBase64(value: string): Uint8Array | null {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]!);
  }
  return btoa(binary);
}

const nonEmpty = (value: string) => value.trim().length > 0;

/**
 * Validates that an issued snapshot is linked to the selected learner, term,
 * template, badge and signature version. Marks are rendered by the client from
 * the authoritative workspace pull; the server verifies identity and metadata
 * linkage plus checksums, and keeps the snapshot immutable.
 */
function assertIssuedSnapshotLinkage(
  args: {
    snapshotJson: string;
    templateVersion: string;
    badgeVersion: string;
    signatureVersion: string;
  },
  term: Doc<'terms'>,
  learner: Doc<'learners'>,
) {
  if (!args.templateVersion.trim() || !args.badgeVersion.trim()) {
    appError('VALIDATION', 'The report template and badge versions are required.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(args.snapshotJson);
  } catch {
    appError('VALIDATION', 'The report snapshot is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    appError('VALIDATION', 'The report snapshot must be a report object.');
  }
  const snapshot = parsed as Record<string, unknown>;
  const learnerSnapshot = snapshot.learner as { id?: unknown } | undefined;
  const termSnapshot = snapshot.term as { id?: unknown } | undefined;
  if (!learnerSnapshot || learnerSnapshot.id !== learner.clientId) {
    appError('VALIDATION', 'The report snapshot does not match the selected learner.');
  }
  if (!termSnapshot || termSnapshot.id !== term.clientId) {
    appError('VALIDATION', 'The report snapshot does not match the selected term.');
  }
  if (snapshot.templateVersion !== args.templateVersion) {
    appError('VALIDATION', 'The report snapshot template version does not match.');
  }
  if (snapshot.badgeVersion !== args.badgeVersion) {
    appError('VALIDATION', 'The report snapshot badge version does not match.');
  }
  if (snapshot.signatureVersion !== args.signatureVersion) {
    appError('VALIDATION', 'The report snapshot signature version does not match.');
  }
}

const reportFieldValidator = {
  attendance: v.string(),
  outOf: v.string(),
  attitudeConduct: v.string(),
  interest: v.string(),
  classTeacherRemarks: v.string(),
  promotedTo: v.string(),
};

const FIELD_KEYS = [
  'attendance',
  'outOf',
  'attitudeConduct',
  'interest',
  'classTeacherRemarks',
  'promotedTo',
] as const;

async function priorReportAudit(
  ctx: Ctx,
  classId: Id<'classes'>,
  actorUserId: Id<'users'>,
  action: string,
  operationId: string,
) {
  const rows = await ctx.db
    .query('auditRecords')
    .withIndex('by_classId', (q) => q.eq('classId', classId))
    .collect();
  return (
    rows.find(
      (row) =>
        row.actorUserId === actorUserId && row.action === action && row.operationId === operationId,
    ) ?? null
  );
}

/**
 * Single-record field save. Full values are persisted locally first by the
 * durable outbox. A repeated operationId returns the original acknowledgement
 * and never writes twice. The audit row records the actual Class Teacher and
 * the fields that changed.
 */
export const saveReportFields = mutation({
  args: {
    classId: v.string(),
    termId: v.string(),
    learnerId: v.string(),
    fields: v.object(reportFieldValidator),
    baseUpdatedAt: v.optional(v.string()),
    operationId: v.string(),
  },
  handler: async (ctx, args) => {
    if (!args.operationId.trim()) appError('VALIDATION', 'Operation ID is required.');
    const { user, cls } = await requireClassTeacher(ctx, args.classId);
    const term = await resolveTerm(ctx, cls, args.termId);
    const learner = await resolveLearner(ctx, cls, args.learnerId);
    for (const value of Object.values(args.fields)) {
      if (value.length > FIELDS_LIMIT) appError('VALIDATION', 'A report field is too long.');
    }
    const prior = await priorReportAudit(
      ctx,
      cls._id,
      user._id,
      'report.fields.save',
      args.operationId,
    );
    if (prior) {
      return { savedAt: prior.at, duplicate: true, changedFields: [] as string[] };
    }
    const existing = await ctx.db
      .query('reportFields')
      .withIndex('by_classId_termId_learnerId', (q) =>
        q.eq('classId', cls._id).eq('termId', term._id).eq('learnerId', learner._id),
      )
      .unique();
    if (existing && existing.updatedAt !== args.baseUpdatedAt) {
      appError(
        'CONFLICT',
        'Report fields changed on another device. Restore the school record and re-enter this edit.',
      );
    }
    const changedFields = FIELD_KEYS.filter((key) =>
      existing ? existing[key] !== args.fields[key] : args.fields[key] !== '',
    );
    const at = nowIso();
    if (existing) {
      await ctx.db.patch(existing._id, {
        ...args.fields,
        userId: user._id,
        updatedAt: at,
      });
    } else {
      await ctx.db.insert('reportFields', {
        ...args.fields,
        classId: cls._id,
        termId: term._id,
        learnerId: learner._id,
        userId: user._id,
        updatedAt: at,
      });
    }
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'report.fields.save',
      entityType: 'reportFields',
      entityId: `${term._id}::${learner._id}`,
      summary: `Saved report completion fields for ${learner.fullName}.`,
      changedFields,
      operationId: args.operationId,
    });
    return { savedAt: at, duplicate: false, changedFields };
  },
});

export const listReportFields = query({
  args: { classId: v.string(), termId: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const cls = await resolveClass(ctx, user._id, args.classId);
    await assertClassPermission(ctx, user._id, cls._id, 'view');
    const term = await resolveTerm(ctx, cls, args.termId);
    const rows = await ctx.db
      .query('reportFields')
      .withIndex('by_classId_termId_learnerId', (q) =>
        q.eq('classId', cls._id).eq('termId', term._id),
      )
      .collect();
    const mapped = [];
    for (const row of rows) {
      const learner = await ctx.db.get(row.learnerId);
      mapped.push({
        classId: cls.clientId,
        termId: term.clientId,
        learnerId: learner?.clientId ?? row.learnerId,
        fields: {
          attendance: row.attendance,
          outOf: row.outOf,
          attitudeConduct: row.attitudeConduct,
          interest: row.interest,
          classTeacherRemarks: row.classTeacherRemarks,
          promotedTo: row.promotedTo,
        },
        updatedAt: row.updatedAt,
      });
    }
    return mapped;
  },
});

const PNG_DATA_PREFIX = 'data:image/png;base64,';
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Recheck the real PNG bytes, not just the data-URL prefix. */
function parsePng(dataUrl: string): { sizeBytes: number; width: number; height: number } | null {
  if (!dataUrl.startsWith(PNG_DATA_PREFIX)) return null;
  const bytes = decodeBase64(dataUrl.slice(PNG_DATA_PREFIX.length));
  if (!bytes || bytes.length < 33) return null;
  for (let index = 0; index < PNG_MAGIC.length; index += 1) {
    if (bytes[index] !== PNG_MAGIC[index]) return null;
  }
  if (String.fromCharCode(...bytes.slice(12, 16)) !== 'IHDR') return null;
  if (String.fromCharCode(...bytes.slice(bytes.length - 8, bytes.length - 4)) !== 'IEND') {
    return null;
  }
  const be32 = (offset: number) =>
    (bytes[offset]! << 24) |
    (bytes[offset + 1]! << 16) |
    (bytes[offset + 2]! << 8) |
    bytes[offset + 3]!;
  return { sizeBytes: bytes.length, width: be32(16), height: be32(20) };
}

/**
 * PNG data URL only. The server decodes the bytes and rejects anything that is
 * not a PNG, plus size and dimension checks before persisting.
 */
export const uploadHeadSignature = mutation({
  args: {
    classId: v.string(),
    dataUrl: v.string(),
    width: v.number(),
    height: v.number(),
    fileName: v.string(),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, cls } = await requireClassTeacher(ctx, args.classId);
    const png = parsePng(args.dataUrl);
    if (!png) {
      appError('VALIDATION', 'The Head Teacher signature must be a real PNG image.');
    }
    const { sizeBytes } = png;
    if (sizeBytes > SIGNATURE_MAX_BYTES)
      appError('VALIDATION', 'Signature must be 512 KB or less.');
    if (args.width < 80 || args.height < 30 || args.width > 4096 || args.height > 4096) {
      appError('VALIDATION', 'Signature dimensions are outside the accepted range.');
    }
    if (png.width !== args.width || png.height !== args.height) {
      appError('VALIDATION', 'Signature dimensions do not match the image.');
    }
    const reason = args.reason?.trim();
    const at = nowIso();
    const rows = await ctx.db
      .query('headSignatures')
      .withIndex('by_classId_version', (q) => q.eq('classId', cls._id))
      .collect();
    const replacing = rows.length > 0;
    if (replacing && !reason) {
      appError('VALIDATION', 'A reason is required to replace the Head Teacher signature.');
    }
    for (const row of rows) {
      if (row.active) await ctx.db.patch(row._id, { active: false });
    }
    const version = rows.reduce((max, row) => Math.max(max, row.version), 0) + 1;
    const id = await ctx.db.insert('headSignatures', {
      classId: cls._id,
      version,
      dataUrl: args.dataUrl,
      mimeType: 'image/png',
      width: args.width,
      height: args.height,
      sizeBytes,
      active: true,
      uploadedBy: user._id,
      uploadedAt: at,
      replacedReason: replacing ? reason : undefined,
    });
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: replacing ? 'signature.replace' : 'signature.upload',
      entityType: 'headSignature',
      entityId: id,
      summary: `Head Teacher signature version ${version} is now active${
        replacing ? ` (replaced: ${reason})` : ''
      }.`,
    });
    return { version, uploadedAt: at };
  },
});

async function decorateSignature(ctx: QueryCtx, row: Doc<'headSignatures'>, classClientId: string) {
  const uploader = await ctx.db.get(row.uploadedBy);
  const uploaderLabel = uploader?.email
    ? `${uploader.name ?? 'Teacher'} <${uploader.email}>`
    : (uploader?.name ?? uploader?.email ?? 'Unknown teacher');
  return { ...row, classId: classClientId, uploader: uploaderLabel };
}

export const activeHeadSignature = query({
  args: { classId: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const cls = await resolveClass(ctx, user._id, args.classId);
    await assertClassPermission(ctx, user._id, cls._id, 'view');
    const row = await ctx.db
      .query('headSignatures')
      .withIndex('by_classId_active', (q) => q.eq('classId', cls._id).eq('active', true))
      .first();
    return row ? decorateSignature(ctx, row, cls.clientId) : null;
  },
});

export const listHeadSignatures = query({
  args: { classId: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const cls = await resolveClass(ctx, user._id, args.classId);
    await assertClassPermission(ctx, user._id, cls._id, 'view');
    const rows = await ctx.db
      .query('headSignatures')
      .withIndex('by_classId_version', (q) => q.eq('classId', cls._id))
      .order('asc')
      .collect();
    const mapped = [];
    for (const row of rows) mapped.push(await decorateSignature(ctx, row, cls.clientId));
    return mapped;
  },
});

async function validateA4Pdf(
  pdfBase64: string,
  expectedChecksum: string,
): Promise<{ bytes: Uint8Array; checksum: string }> {
  if (pdfBase64.length > Math.ceil((PDF_MAX_BYTES * 4) / 3) + 8) {
    appError('VALIDATION', 'The issued PDF is too large.');
  }
  const bytes = decodeBase64(pdfBase64);
  if (!bytes || bytes.length === 0) appError('VALIDATION', 'The issued PDF is not valid base64.');
  if (bytes.length > PDF_MAX_BYTES) appError('VALIDATION', 'The issued PDF is too large.');
  const latin = String.fromCharCode(...bytes.slice(0, Math.min(bytes.length, 512)));
  if (!latin.startsWith('%PDF-')) appError('VALIDATION', 'The issued artifact must be a PDF.');
  const digest = await bytesChecksum(bytes);
  if (digest !== expectedChecksum.toLowerCase()) {
    appError('INTEGRITY', 'The issued PDF checksum does not match its content.');
  }
  // Verify the exact A4 portrait page size declared in the PDF.
  let text = '';
  for (let index = 0; index < bytes.length; index += 1) text += String.fromCharCode(bytes[index]!);
  const match = text.match(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/);
  if (!match) appError('VALIDATION', 'The issued PDF has no page size.');
  const width = Number(match[3]) - Number(match[1]);
  const height = Number(match[4]) - Number(match[2]);
  if (Math.abs(width - 595.28) > 2 || Math.abs(height - 841.89) > 2) {
    appError('VALIDATION', 'The issued PDF must use an exact A4 portrait page.');
  }
  return { bytes, checksum: digest };
}

async function storePdfChunks(
  ctx: MutationCtx,
  reportId: string,
  bytes: Uint8Array,
  digest: string,
  createdAt: string,
): Promise<void> {
  let chunkIndex = 0;
  for (let offset = 0; offset < bytes.length; offset += PDF_CHUNK_BYTES) {
    const slice = bytes.slice(offset, offset + PDF_CHUNK_BYTES);
    await ctx.db.insert('issuedReportArtifacts', {
      reportId,
      chunkIndex,
      data: encodeBase64(slice),
      mimeType: 'application/pdf',
      byteLength: bytes.length,
      checksum: digest,
      createdAt,
    });
    chunkIndex += 1;
  }
}

async function hasArtifact(ctx: Ctx, reportId: string): Promise<boolean> {
  const row = await ctx.db
    .query('issuedReportArtifacts')
    .withIndex('by_reportId', (q) => q.eq('reportId', reportId))
    .first();
  return Boolean(row);
}

type IssuedRow = Doc<'issuedReports'>;

async function mapIssuedRow(ctx: Ctx, row: IssuedRow) {
  const cls = await ctx.db.get(row.classId);
  const term = await ctx.db.get(row.termId);
  const learner = await ctx.db.get(row.learnerId);
  return {
    ...row,
    classId: cls?.clientId ?? row.classId,
    termId: term?.clientId ?? row.termId,
    learnerId: learner?.clientId ?? row.learnerId,
    hasPdf: await hasArtifact(ctx, row.reportId),
  };
}

async function assertSnapshotIntegrity(row: IssuedRow) {
  if ((await checksum(row.snapshotJson)) !== row.checksum) {
    appError('INTEGRITY', 'This issued report does not match its recorded checksum.');
  }
}

export const issuedReportsForLearner = query({
  args: { classId: v.string(), termId: v.string(), learnerId: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const cls = await resolveClass(ctx, user._id, args.classId);
    await assertClassPermission(ctx, user._id, cls._id, 'view');
    const term = await resolveTerm(ctx, cls, args.termId);
    const learner = await resolveLearner(ctx, cls, args.learnerId);
    const rows = await ctx.db
      .query('issuedReports')
      .withIndex('by_classId_termId_learnerId', (q) =>
        q.eq('classId', cls._id).eq('termId', term._id).eq('learnerId', learner._id),
      )
      .order('asc')
      .collect();
    const mapped = [];
    for (const row of rows) {
      await assertSnapshotIntegrity(row);
      mapped.push(await mapIssuedRow(ctx, row));
    }
    return mapped;
  },
});

/** Paginated cloud retrieval within the authorised class/learner scope. */
export const issuedReportsPage = query({
  args: {
    classId: v.string(),
    termId: v.optional(v.string()),
    learnerId: v.optional(v.string()),
    cursor: v.optional(v.union(v.string(), v.null())),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const cls = await resolveClass(ctx, user._id, args.classId);
    await assertClassPermission(ctx, user._id, cls._id, 'view');
    const term = args.termId ? await resolveTerm(ctx, cls, args.termId) : null;
    const learner = args.learnerId ? await resolveLearner(ctx, cls, args.learnerId) : null;
    const limit = Math.min(Math.max(Math.floor(args.limit ?? 25), 1), 100);
    const page = await ctx.db
      .query('issuedReports')
      .withIndex('by_classId_issuedAt', (q) => q.eq('classId', cls._id))
      .order('asc')
      .paginate({ numItems: limit, cursor: args.cursor ?? null });
    const filtered = page.page.filter(
      (row) => (!term || row.termId === term._id) && (!learner || row.learnerId === learner._id),
    );
    const rows = [];
    for (const row of filtered) {
      await assertSnapshotIntegrity(row);
      rows.push(await mapIssuedRow(ctx, row));
    }
    return {
      rows,
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

async function storeIssuedPdf(
  ctx: MutationCtx,
  reportId: string,
  pdfBase64: string,
  pdfChecksum: string,
  createdAt: string,
) {
  const { bytes, checksum: digest } = await validateA4Pdf(pdfBase64, pdfChecksum);
  await storePdfChunks(ctx, reportId, bytes, digest, createdAt);
}

/**
 * Store an immutable snapshot plus its exact PDF artifact. A reissue creates a
 * new report id and keeps the earlier snapshot, PDF and versions untouched.
 */
export const issueReport = mutation({
  args: {
    classId: v.string(),
    termId: v.string(),
    learnerId: v.string(),
    snapshotJson: v.string(),
    templateVersion: v.string(),
    badgeVersion: v.string(),
    signatureVersion: v.string(),
    previousReportId: v.optional(v.string()),
    reason: v.optional(v.string()),
    pdfBase64: v.string(),
    pdfChecksum: v.string(),
    operationId: v.string(),
  },
  handler: async (ctx, args) => {
    if (!args.operationId.trim()) appError('VALIDATION', 'Operation ID is required.');
    const { user, cls } = await requireClassTeacher(ctx, args.classId);
    const term = await resolveTerm(ctx, cls, args.termId);
    const learner = await resolveLearner(ctx, cls, args.learnerId);
    if (args.snapshotJson.length > 1_000_000)
      appError('VALIDATION', 'Report snapshot is too large.');
    const priorAudit = await priorReportAudit(
      ctx,
      cls._id,
      user._id,
      args.previousReportId ? 'report.reissue' : 'report.issue',
      args.operationId,
    );
    if (priorAudit) {
      const applied = await ctx.db.get(priorAudit.entityId as Id<'issuedReports'>);
      if (applied) {
        return {
          duplicate: true,
          reportId: applied.reportId,
          version: applied.version,
          checksum: applied.checksum,
          issuedAt: applied.issuedAt,
          hasPdf: await hasArtifact(ctx, applied.reportId),
        };
      }
    }
    const signatureVersion = Number(args.signatureVersion);
    const signature = Number.isInteger(signatureVersion)
      ? await ctx.db
          .query('headSignatures')
          .withIndex('by_classId_version', (q) =>
            q.eq('classId', cls._id).eq('version', signatureVersion),
          )
          .unique()
      : null;
    if (!signature) {
      appError('VALIDATION', 'The signature version on this report does not exist for the class.');
    }
    if (!signature.active) {
      appError(
        'VALIDATION',
        'A new report must use the active Head Teacher signature version. Refresh and try again.',
      );
    }
    assertIssuedSnapshotLinkage(args, term, learner);
    let previous: Doc<'issuedReports'> | null = null;
    if (args.previousReportId) {
      previous = await ctx.db
        .query('issuedReports')
        .withIndex('by_reportId', (q) => q.eq('reportId', args.previousReportId!))
        .unique();
      const sameLearner =
        previous &&
        previous.classId === cls._id &&
        previous.termId === term._id &&
        previous.learnerId === learner._id;
      if (!sameLearner || !nonEmpty(args.reason ?? '')) {
        appError('VALIDATION', 'A reissue requires a reason and an existing issued report.');
      }
    }
    // Validate before inserting so a bad artifact cannot leave a half-issued report.
    await validateA4Pdf(args.pdfBase64, args.pdfChecksum);
    const at = nowIso();
    const digest = await checksum(args.snapshotJson);
    const reportId = `report_${crypto.randomUUID()}`;
    const siblings = await ctx.db
      .query('issuedReports')
      .withIndex('by_classId_termId_learnerId', (q) =>
        q.eq('classId', cls._id).eq('termId', term._id).eq('learnerId', learner._id),
      )
      .collect();
    const version = siblings.reduce((max, row) => Math.max(max, row.version), 0) + 1;
    const id = await ctx.db.insert('issuedReports', {
      classId: cls._id,
      termId: term._id,
      learnerId: learner._id,
      reportId,
      version,
      previousReportId: args.previousReportId,
      state: 'issued',
      snapshotJson: args.snapshotJson,
      checksum: digest,
      templateVersion: args.templateVersion,
      badgeVersion: args.badgeVersion,
      signatureVersion: args.signatureVersion,
      reason: args.reason?.trim() || undefined,
      issuedBy: user._id,
      issuedAt: at,
    });
    await storeIssuedPdf(ctx, reportId, args.pdfBase64, args.pdfChecksum, at);
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: args.previousReportId ? 'report.reissue' : 'report.issue',
      entityType: 'issuedReport',
      entityId: id,
      summary: `Official report version ${version} issued with immutable PDF.`,
      operationId: args.operationId,
    });
    return { duplicate: false, reportId, version, checksum: digest, issuedAt: at, hasPdf: true };
  },
});

/** Adds a PDF only to an issued report that has no artifact yet. Never replaces one. */
export const storeIssuedReportPdf = mutation({
  args: { reportId: v.string(), pdfBase64: v.string(), pdfChecksum: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const row = await ctx.db
      .query('issuedReports')
      .withIndex('by_reportId', (q) => q.eq('reportId', args.reportId))
      .unique();
    if (!row) appError('NOT_FOUND', 'Issued report not found.');
    const cls = await ctx.db.get(row.classId);
    if (!cls) appError('NOT_FOUND', 'Class not found.');
    const { membership } = await assertClassPermission(ctx, user._id, cls._id, 'enterMarks');
    if (classRole(membership.role) !== 'class_teacher') {
      appError('FORBIDDEN', 'Only the Class Teacher can store an issued report PDF.');
    }
    if (await hasArtifact(ctx, args.reportId)) {
      appError(
        'VALIDATION',
        'This issued report already has an immutable PDF. Reissue to create a new version.',
      );
    }
    await assertSnapshotIntegrity(row);
    const at = nowIso();
    await storeIssuedPdf(ctx, args.reportId, args.pdfBase64, args.pdfChecksum, at);
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'report.pdf.store',
      entityType: 'issuedReport',
      entityId: row.reportId,
      summary: `Stored the issued PDF artifact for report version ${row.version}.`,
    });
    return { storedAt: at };
  },
});

export const issuedReport = query({
  args: { reportId: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const row = await ctx.db
      .query('issuedReports')
      .withIndex('by_reportId', (q) => q.eq('reportId', args.reportId))
      .unique();
    if (!row) return null;
    await assertClassPermission(ctx, user._id, row.classId, 'view');
    await assertSnapshotIntegrity(row);
    return mapIssuedRow(ctx, row);
  },
});

/** Authorised retrieval of the exact issued PDF bytes (chunked base64). */
export const issuedReportArtifact = query({
  args: { reportId: v.string() },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    const row = await ctx.db
      .query('issuedReports')
      .withIndex('by_reportId', (q) => q.eq('reportId', args.reportId))
      .unique();
    if (!row) appError('NOT_FOUND', 'Issued report not found.');
    await assertClassPermission(ctx, user._id, row.classId, 'view');
    const chunks = (
      await ctx.db
        .query('issuedReportArtifacts')
        .withIndex('by_reportId', (q) => q.eq('reportId', args.reportId))
        .collect()
    ).sort((a, b) => a.chunkIndex - b.chunkIndex);
    if (chunks.length === 0) appError('NOT_FOUND', 'This issued report has no PDF artifact.');
    const total = chunks[0]!.byteLength;
    const checksumValue = chunks[0]!.checksum;
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      if (chunk.byteLength !== total || chunk.checksum !== checksumValue) {
        appError('INTEGRITY', 'The issued PDF chunks do not agree.');
      }
      const decoded = decodeBase64(chunk.data);
      if (!decoded) appError('INTEGRITY', 'The issued PDF data is damaged.');
      if (offset + decoded.length > total) appError('INTEGRITY', 'The issued PDF data is damaged.');
      bytes.set(decoded, offset);
      offset += decoded.length;
    }
    if (offset !== total) appError('INTEGRITY', 'The issued PDF is incomplete.');
    if ((await bytesChecksum(bytes)) !== checksumValue) {
      appError('INTEGRITY', 'The issued PDF does not match its recorded checksum.');
    }
    return {
      reportId: args.reportId,
      mimeType: 'application/pdf' as const,
      byteLength: total,
      checksum: checksumValue,
      chunks: chunks.map((chunk) => ({ chunkIndex: chunk.chunkIndex, data: chunk.data })),
    };
  },
});

/** Durable attribution record for an SBA workbook import. */
export const recordSbaImport = mutation({
  args: {
    classId: v.string(),
    subjectId: v.string(),
    preparedByName: v.optional(v.string()),
    onBehalfOf: v.optional(v.string()),
    countsJson: v.string(),
    operationId: v.string(),
  },
  handler: async (ctx, args) => {
    if (!args.operationId.trim()) appError('VALIDATION', 'Operation ID is required.');
    if (args.countsJson.length > 5000) appError('VALIDATION', 'Import summary is too large.');
    const user = await getViewer(ctx);
    const cls = await resolveClass(ctx, user._id, args.classId);
    const subject = await resolveSubject(ctx, cls, args.subjectId);
    if (isBasicOneToNine(cls.level) && isOwopSubjectName(subject.name)) {
      appError('VALIDATION', 'Our World Our People (OWOP) is not assessed in Basic 1-9.');
    }
    await assertSubjectPermission(ctx, user._id, subject._id, 'enterMarks');
    const prior = await priorReportAudit(ctx, cls._id, user._id, 'import.sba', args.operationId);
    if (prior) return { recordedAt: prior.at, duplicate: true };
    const at = nowIso();
    const uploader = user.name ?? user.email ?? user._id;
    const uploaderEmail = user.email ?? null;
    const preparedBy = args.preparedByName?.trim() || undefined;
    const onBehalfOf = args.onBehalfOf?.trim() || undefined;
    await writeAudit(ctx, {
      classId: cls._id,
      actorUserId: user._id,
      action: 'import.sba',
      entityType: 'sbaWorkbook',
      entityId: `${cls._id}::${subject._id}`,
      summary: preparedBy
        ? `SBA marks imported for ${subject.name}. Uploaded by ${uploader}${onBehalfOf ? `; prepared by ${preparedBy}${preparedBy !== onBehalfOf ? ` (on behalf of ${onBehalfOf})` : ''}` : `; prepared by ${preparedBy}`}.`
        : `SBA marks imported for ${subject.name} by ${uploader}.`,
      detailsJson: JSON.stringify({
        uploadedBy: uploader,
        uploaderName: user.name ?? null,
        uploaderEmail,
        preparedBy: preparedBy ?? null,
        onBehalfOf: onBehalfOf ?? null,
        counts: args.countsJson,
      }),
      operationId: args.operationId,
    });
    return { recordedAt: at, duplicate: false };
  },
});
