import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { appError } from './authz';
import { computeOverallResults, computeSubjectResults } from './assessment';

type Ctx = QueryCtx | MutationCtx;

export const REPORT_SCHOOL_IDENTITY = {
  name: 'Kpogede Community School',
  address: 'Post Office Box DS 690, Dansoman- Accra. Location: Off Fiagbenu Road,',
  location: 'Kpogede: Telephone Nos. 0246171391 Ghana Post VV-0093-0454 momo: 0245369048',
} as const;

export const REPORT_TEMPLATE_VERSION = 'kpcogede-report-a4-v1';
export const ORDER_OF_MERIT_TEMPLATE_VERSION = 'masba-order-of-merit-a4-landscape-v1';

export function isBasicOneToNine(level: string): boolean {
  return /\bbasic\s*([1-9])(?!\d)/i.test(level.trim());
}

export function isOwopSubjectName(value: string): boolean {
  const name = value.trim().toUpperCase();
  return name === 'OWOP' || name.includes('OUR WORLD OUR PEOPLE');
}

/** School curriculum policy reused by both report sheets and Order of Merit. */
export function owopExcluded(
  level: string,
  owopEnabled: boolean | undefined,
  name: string,
): boolean {
  if (!isOwopSubjectName(name)) return false;
  if (isBasicOneToNine(level)) return true;
  return owopEnabled !== true;
}

export function ordinalLabel(position: number | null): string {
  if (position === null || !Number.isInteger(position) || position < 1) return '';
  const mod100 = position % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${position}TH`;
  switch (position % 10) {
    case 1:
      return `${position}ST`;
    case 2:
      return `${position}ND`;
    case 3:
      return `${position}RD`;
    default:
      return `${position}TH`;
  }
}

/** Real Convex returns hex SHA-256; convex-test returns base64. Normalize both. */
export function normalizeStoredSha256(value: string): string {
  const trimmed = value.trim();
  if (/^[0-9a-f]{64}$/i.test(trimmed)) return trimmed.toLowerCase();
  try {
    const binary = atob(trimmed);
    const hex = Array.from(binary)
      .map((char) => char.charCodeAt(0).toString(16).padStart(2, '0'))
      .join('');
    if (hex.length === 64) return hex;
  } catch {
    // Fall through to a lower-cased raw comparison.
  }
  return trimmed.toLowerCase();
}

export function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.getUTCFullYear() === Number(match[1]) &&
    date.getUTCMonth() + 1 === Number(match[2]) &&
    date.getUTCDate() === Number(match[3])
  );
}

export function performanceBand(total: number): { grade: number; meaning: string } {
  if (total >= 80) return { grade: 1, meaning: 'ADVANCE (A)' };
  if (total >= 75) return { grade: 2, meaning: 'PROFICIENT (P)' };
  if (total >= 70) return { grade: 3, meaning: 'APPROACHING PROFICIENCY (AP)' };
  if (total >= 65) return { grade: 4, meaning: 'DEVELOPING (D)' };
  return { grade: 5, meaning: 'BEGINNING (B)' };
}

function sameNumber(a: unknown, b: number | null, tolerance = 1e-9): boolean {
  if (b === null) return a === null || a === undefined;
  if (typeof a !== 'number' || !Number.isFinite(a)) return false;
  return Math.abs(a - b) <= tolerance;
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    appError('VALIDATION', `${label} is missing or not an object.`);
  }
  return value as Record<string, unknown>;
}

function parseSnapshot(json: string, label: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    appError('VALIDATION', `${label} is not valid JSON.`);
  }
  return record(parsed, label);
}

async function classFinalizations(ctx: Ctx, classId: Id<'classes'>) {
  return ctx.db
    .query('finalizations')
    .withIndex('by_classId_scope', (q) => q.eq('classId', classId))
    .collect();
}

/**
 * Independently validate an official report snapshot against authoritative
 * Convex records and the canonical calculation functions. Returns the parsed
 * snapshot only when every printed value matches.
 */
export async function validateReportSnapshot(
  ctx: Ctx,
  args: {
    classId: Id<'classes'>;
    termId: Id<'terms'>;
    learnerId: Id<'learners'>;
    snapshotJson: string;
    signatureVersion: string;
  },
): Promise<{ snapshot: Record<string, unknown>; cls: Doc<'classes'>; learner: Doc<'learners'> }> {
  const snapshot = parseSnapshot(args.snapshotJson, 'Report snapshot');
  const cls = await ctx.db.get(args.classId);
  if (!cls) appError('NOT_FOUND', 'Class not found or not accessible.');
  if (cls.termId !== args.termId) appError('VALIDATION', 'The term does not belong to this class.');
  const learner = await ctx.db.get(args.learnerId);
  if (!learner || learner.classId !== args.classId || learner.status !== 'active') {
    appError('VALIDATION', 'The learner is not active in this class.');
  }
  if (snapshot.templateVersion !== REPORT_TEMPLATE_VERSION) {
    appError('VALIDATION', 'The report template version is not recognised.');
  }
  if (snapshot.learnerId !== undefined && snapshot.learnerId !== args.learnerId) {
    appError('VALIDATION', 'The report learner does not match the requested learner.');
  }
  const snapshotLearner = record(snapshot.learner, 'Report learner');
  if (snapshotLearner.id !== args.learnerId || snapshotLearner.fullName !== learner.fullName) {
    appError('VALIDATION', 'The report learner details do not match the authoritative roster.');
  }
  const school = record(snapshot.school, 'Report school identity');
  if (
    school.name !== REPORT_SCHOOL_IDENTITY.name ||
    school.address !== REPORT_SCHOOL_IDENTITY.address ||
    school.location !== REPORT_SCHOOL_IDENTITY.location
  ) {
    appError('VALIDATION', 'The report school identity does not match the authorised template.');
  }
  if (snapshot.className !== cls.name) {
    appError('VALIDATION', 'The report class name does not match the authoritative class.');
  }
  const term = await ctx.db.get(args.termId);
  if (!term) appError('VALIDATION', 'The report term does not exist.');
  if (snapshot.term && record(snapshot.term, 'Report term').id !== args.termId) {
    appError('VALIDATION', 'The report term does not match the authoritative term.');
  }
  const year = await ctx.db.get(term.academicYearId);
  if (snapshot.academicYear !== (year?.name ?? '')) {
    appError('VALIDATION', 'The report academic year does not match the authoritative year.');
  }

  // Require all subject and overall results to be finalized under the existing
  // governance workflow.
  const finalizations = await classFinalizations(ctx, args.classId);
  if (!finalizations.some((row) => row.scope === 'overall' && !row.reopenedAt)) {
    appError('VALIDATION', 'Finalize the overall class results before issuing a report.');
  }

  const allSubjects = await ctx.db
    .query('subjects')
    .withIndex('by_classId', (q) => q.eq('classId', args.classId))
    .collect();
  const subjects = allSubjects.filter(
    (subject) => !owopExcluded(cls.level, cls.owopEnabled, subject.name),
  );
  if (subjects.length === 0) appError('VALIDATION', 'The class has no reportable subjects.');
  for (const subject of subjects) {
    if (
      !finalizations.some(
        (row) => row.scope === 'subject' && row.subjectId === subject._id && !row.reopenedAt,
      )
    ) {
      appError('VALIDATION', `Finalize subject results first: ${subject.name}.`);
    }
  }

  const snapshotSubjects = snapshot.subjects;
  if (!Array.isArray(snapshotSubjects) || snapshotSubjects.length !== subjects.length) {
    appError('VALIDATION', 'The report subject list does not match the authoritative subjects.');
  }
  const rowsById = new Map<string, Record<string, unknown>>();
  for (const rawRow of snapshotSubjects) {
    const row = record(rawRow, 'Report subject row');
    if (typeof row.subjectId !== 'string')
      appError('VALIDATION', 'A report subject row is missing its subject.');
    if (rowsById.has(row.subjectId))
      appError('VALIDATION', 'The report has a duplicate subject row.');
    rowsById.set(row.subjectId, row);
  }

  let sumTotals = 0;
  let totalMax = 0;
  for (const subject of subjects) {
    const scheme = await ctx.db.get(subject.schemeId);
    if (!scheme) appError('VALIDATION', `The subject ${subject.name} has no assessment scheme.`);
    const components = await ctx.db
      .query('assessmentComponents')
      .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
      .collect();
    const caMax = components
      .filter((component) => component.kind === 'ca')
      .reduce((sum, component) => sum + component.max, 0);
    const examRawMax = components
      .filter((component) => component.kind === 'exam')
      .reduce((sum, component) => sum + component.max, 0);
    if (
      caMax !== 50 ||
      examRawMax !== 100 ||
      scheme.examScaleMax !== 50 ||
      components.filter((component) => component.kind === 'exam').length !== 1
    ) {
      appError('VALIDATION', `The report template requires the 50/50 scheme: ${subject.name}.`);
    }
    const results = await computeSubjectResults(ctx, subject);
    const result = results.find((entry) => entry.learnerId === args.learnerId);
    if (!result?.complete || result.total === null) {
      appError('VALIDATION', `Subject results are incomplete: ${subject.name}.`);
    }
    const row = rowsById.get(subject._id);
    if (!row) appError('VALIDATION', `The report is missing the subject row: ${subject.name}.`);
    const band = performanceBand(result.total);
    const position = result.finalPosition ?? result.provisionalPosition;
    if (
      row.name !== subject.name ||
      !sameNumber(row.classHomework, result.caTotal) ||
      !sameNumber(row.exam, result.examScaled) ||
      !sameNumber(row.total, result.total) ||
      row.grade !== band.grade ||
      row.remark !== band.meaning ||
      !sameNumber(row.position, position) ||
      row.complete !== true
    ) {
      appError(
        'VALIDATION',
        `The report values for ${subject.name} do not match the authoritative calculated results.`,
      );
    }
    sumTotals += result.total;
    totalMax += caMax + scheme.examScaleMax;
  }

  const totals = record(snapshot.totals, 'Report totals');
  const totalAverage = totalMax > 0 ? (sumTotals / totalMax) * 100 : null;
  const totalBand = totalAverage === null ? null : performanceBand(totalAverage);
  const overall = await computeOverallResults(ctx, args.classId);
  const overallRow = overall.results.find((entry) => entry.learnerId === args.learnerId);
  if (!overall.finalReady || !overallRow?.complete || overallRow.finalPosition === null) {
    appError('VALIDATION', 'Overall class results are not complete and final.');
  }
  if (
    !sameNumber(totals.total, sumTotals) ||
    !sameNumber(totals.average, totalAverage) ||
    totals.grade !== (totalBand?.grade ?? null) ||
    totals.remark !== (totalBand?.meaning ?? null) ||
    totals.complete !== true ||
    !sameNumber(totals.overallPosition, overallRow.finalPosition) ||
    totals.overallPositionLabel !== ordinalLabel(overallRow.finalPosition)
  ) {
    appError(
      'VALIDATION',
      'The report total or class position does not match the authoritative calculated results.',
    );
  }

  const numberOnRoll = (
    await ctx.db
      .query('learners')
      .withIndex('by_classId', (q) => q.eq('classId', args.classId))
      .collect()
  ).filter((entry) => entry.status === 'active').length;
  if (snapshot.numberOnRoll !== numberOnRoll) {
    appError('VALIDATION', 'The report number on roll does not match the authoritative roster.');
  }
  if (typeof snapshot.badgeVersion !== 'string' || !snapshot.badgeVersion.trim()) {
    appError('VALIDATION', 'The report badge version is missing.');
  }

  const signatureVersionNumber = Number(args.signatureVersion);
  const signature = Number.isInteger(signatureVersionNumber)
    ? await ctx.db
        .query('headSignatures')
        .withIndex('by_classId_version', (q) =>
          q.eq('classId', args.classId).eq('version', signatureVersionNumber),
        )
        .unique()
    : null;
  if (!signature) {
    appError('VALIDATION', 'The signature version on this report does not exist for the class.');
  }
  if (
    snapshot.signatureVersion !== String(signature.version) ||
    snapshot.signature !== signature.dataUrl
  ) {
    appError(
      'VALIDATION',
      'The report signature does not match the recorded class signature version.',
    );
  }
  if (!signature.schoolAuthorizationConfirmed) {
    appError('VALIDATION', 'The Head Teacher signature lacks recorded school authorisation.');
  }
  const manual = record(snapshot.manual, 'Report manual fields');
  if (typeof manual.classTeacherRemarks !== 'string' || !manual.classTeacherRemarks.trim()) {
    appError('VALIDATION', "Class Teacher's Remarks are required.");
  }

  return { snapshot, cls, learner };
}

function orderOfMeritSubjectLabel(name: string, code: string): string {
  const upper = name.toUpperCase();
  if (upper.includes('ENGLISH')) return 'ENG. LANG';
  if (upper.includes('MATH')) return 'MATHS';
  if (upper.includes('SCIENCE')) return 'SCIENCE';
  if (upper.includes('OUR WORLD OUR PEOPLE') || /\bOWOP\b/.test(upper)) return 'OWOP';
  if (upper.includes('RELIGIOUS') || /\bRME\b/.test(upper)) return 'RME';
  if (/\bEWE\b/.test(upper)) return 'EWE';
  if (upper.includes('COMPUT')) return 'COMPTG';
  if (upper.includes('CREATIVE')) return 'CR. ARTS';
  if (upper.includes('HISTORY')) return 'HISTORY';
  if (upper.includes('FRENCH')) return 'FRENCH';
  return code.trim().toUpperCase() || upper;
}

function orderOfMeritClassLabel(cls: Doc<'classes'>): string {
  const name = cls.name.trim();
  const level = (cls.level ?? '').trim();
  if (!level) return name;
  if (level.toLowerCase() === name.toLowerCase()) return name;
  if (name) {
    const lowerName = name.toLowerCase();
    const lowerLevel = level.toLowerCase();
    let from = 0;
    while (from <= lowerLevel.length - lowerName.length) {
      const index = lowerLevel.indexOf(lowerName, from);
      if (index === -1) break;
      const before = index === 0 || !/[a-z0-9]/i.test(lowerLevel[index - 1]!);
      const afterIndex = index + lowerName.length;
      const after = afterIndex === lowerLevel.length || !/[a-z0-9]/i.test(lowerLevel[afterIndex]!);
      if (before && after) return level;
      from = index + 1;
    }
  }
  return name;
}

/**
 * Independently validate an official Order of Merit snapshot: school identity,
 * class metadata, ranking policy, subject columns, learner roster, per-subject
 * scores, additive total and competition positions.
 */
export async function validateOrderOfMeritSnapshot(
  ctx: Ctx,
  args: {
    classId: Id<'classes'>;
    termId: Id<'terms'>;
    issueDate: string;
    snapshotJson: string;
    templateVersion: string;
    resultSignature: string;
  },
): Promise<{ snapshot: Record<string, unknown>; cls: Doc<'classes'> }> {
  const snapshot = parseSnapshot(args.snapshotJson, 'Order of Merit snapshot');
  const cls = await ctx.db.get(args.classId);
  if (!cls) appError('NOT_FOUND', 'Class not found or not accessible.');
  if (cls.termId !== args.termId) appError('VALIDATION', 'The term does not belong to this class.');
  if (snapshot.status !== 'official') {
    appError('VALIDATION', 'Only an official Order of Merit can be issued.');
  }
  if (snapshot.totalPositionConsistent === false) {
    appError(
      'VALIDATION',
      'TOTAL and POSITION IN CLASS disagree. The school must decide which result is authoritative.',
    );
  }
  if (
    snapshot.templateVersion !== args.templateVersion ||
    args.templateVersion !== ORDER_OF_MERIT_TEMPLATE_VERSION
  ) {
    appError('VALIDATION', 'The Order of Merit template version is not recognised.');
  }
  if (!args.resultSignature.trim() || snapshot.resultSignature !== args.resultSignature) {
    appError('VALIDATION', 'The Order of Merit result signature is missing or does not match.');
  }
  if (snapshot.issueDate !== args.issueDate) {
    appError('VALIDATION', 'The Order of Merit issue date does not match the snapshot.');
  }

  const profile = await ctx.db
    .query('schoolProfiles')
    .withIndex('by_ownerUserId', (q) => q.eq('ownerUserId', cls.ownerUserId))
    .unique();
  const schoolName = (profile?.schoolName ?? '').trim();
  const schoolSubheading = (profile?.schoolSubheading ?? '').trim();
  if (!schoolName)
    appError('VALIDATION', 'The school name is not configured for official documents.');
  if (snapshot.schoolName !== schoolName || snapshot.schoolSubheading !== schoolSubheading) {
    appError('VALIDATION', 'The Order of Merit school identity does not match the school profile.');
  }
  const policy =
    profile?.rankingPolicy === 'sum_of_subject_totals'
      ? 'sum_of_subject_totals'
      : 'weighted_average';
  if (snapshot.rankingPolicy !== policy) {
    appError(
      'VALIDATION',
      'The Order of Merit ranking policy does not match the school configuration.',
    );
  }

  const term = await ctx.db.get(args.termId);
  if (!term) appError('VALIDATION', 'The term does not exist.');
  const year = await ctx.db.get(term.academicYearId);
  const classLabel = orderOfMeritClassLabel(cls);
  if (
    snapshot.className !== classLabel ||
    snapshot.classTitle !== `ORDER OF MERIT ${classLabel.toUpperCase()}` ||
    snapshot.classLevel !== cls.level ||
    snapshot.termLabel !== (term.sequence ? String(term.sequence) : term.name) ||
    snapshot.academicYear !== (year?.name ?? '')
  ) {
    appError(
      'VALIDATION',
      'The Order of Merit class or term metadata does not match the authoritative class.',
    );
  }

  const allSubjects = await ctx.db
    .query('subjects')
    .withIndex('by_classId', (q) => q.eq('classId', args.classId))
    .collect();
  const subjects = allSubjects.filter(
    (subject) => !owopExcluded(cls.level, cls.owopEnabled, subject.name),
  );
  if (subjects.length === 0) appError('VALIDATION', 'The class has no Order of Merit subjects.');
  const snapshotSubjectsRaw = snapshot.subjects;
  if (!Array.isArray(snapshotSubjectsRaw) || snapshotSubjectsRaw.length !== subjects.length) {
    appError(
      'VALIDATION',
      'The Order of Merit subject columns do not match the authoritative subjects.',
    );
  }
  const snapshotSubjects = snapshotSubjectsRaw.map((raw) => record(raw, 'Order of Merit subject'));
  const subjectById = new Map(subjects.map((subject) => [subject._id, subject]));
  const seenSubjectIds = new Set<string>();
  for (const entry of snapshotSubjects) {
    const subject =
      typeof entry.subjectId === 'string'
        ? subjectById.get(entry.subjectId as Id<'subjects'>)
        : undefined;
    if (!subject || seenSubjectIds.has(entry.subjectId as string)) {
      appError('VALIDATION', 'The Order of Merit has an unknown or duplicate subject column.');
    }
    seenSubjectIds.add(entry.subjectId as string);
    const scheme = await ctx.db.get(subject.schemeId);
    if (!scheme) appError('VALIDATION', `The subject ${subject.name} has no assessment scheme.`);
    const components = await ctx.db
      .query('assessmentComponents')
      .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
      .collect();
    const max =
      components
        .filter((component) => component.kind === 'ca')
        .reduce((sum, component) => sum + component.max, 0) + scheme.examScaleMax;
    if (
      entry.label !== orderOfMeritSubjectLabel(subject.name, subject.code) ||
      entry.name !== subject.name ||
      entry.includedInOverall !== subject.includeInOverall ||
      entry.totalMax !== max
    ) {
      appError(
        'VALIDATION',
        `The Order of Merit subject column ${subject.name} does not match the authoritative configuration.`,
      );
    }
  }

  const learners = (
    await ctx.db
      .query('learners')
      .withIndex('by_classId', (q) => q.eq('classId', args.classId))
      .collect()
  ).filter((learner) => learner.status === 'active');
  if (snapshot.numberInClass !== learners.length) {
    appError('VALIDATION', 'The Order of Merit number in class does not match the roster.');
  }
  const overall = await computeOverallResults(ctx, args.classId);
  if (!overall.finalReady) {
    appError('VALIDATION', 'Every learner needs complete results for all required subjects.');
  }
  const overallById = new Map(overall.results.map((result) => [result.learnerId, result]));
  const subjectResults = new Map<
    string,
    Map<string, { total: number | null; complete: boolean }>
  >();
  for (const subject of subjects) {
    const results = await computeSubjectResults(ctx, subject);
    subjectResults.set(subject._id, new Map(results.map((result) => [result.learnerId, result])));
  }
  const includedSubjectIds = new Set(
    subjects.filter((subject) => subject.includeInOverall).map((subject) => subject._id),
  );
  const snapshotRowsRaw = snapshot.rows;
  if (!Array.isArray(snapshotRowsRaw) || snapshotRowsRaw.length !== learners.length) {
    appError('VALIDATION', 'The Order of Merit learner rows do not match the active roster.');
  }
  const rows = snapshotRowsRaw.map((raw) => record(raw, 'Order of Merit row'));
  const learnerById = new Map(learners.map((learner) => [learner._id, learner]));
  const seenLearners = new Set<string>();
  let previousPosition = 0;
  let previousName = '';
  for (const row of rows) {
    const learner =
      typeof row.learnerId === 'string'
        ? learnerById.get(row.learnerId as Id<'learners'>)
        : undefined;
    if (!learner || seenLearners.has(row.learnerId as string)) {
      appError('VALIDATION', 'The Order of Merit has an unknown or duplicate learner row.');
    }
    seenLearners.add(row.learnerId as string);
    if (row.learnerName !== learner.fullName) {
      appError('VALIDATION', 'An Order of Merit learner name does not match the roster.');
    }
    const scoresRaw = row.scores;
    if (!Array.isArray(scoresRaw) || scoresRaw.length !== snapshotSubjects.length) {
      appError('VALIDATION', 'An Order of Merit row has the wrong number of subject scores.');
    }
    let sum = 0;
    let counted = 0;
    for (let index = 0; index < snapshotSubjects.length; index += 1) {
      const subjectId = snapshotSubjects[index]!.subjectId as Id<'subjects'>;
      const expected = subjectResults.get(subjectId)?.get(learner._id);
      const expectedScore = expected?.complete && expected.total !== null ? expected.total : null;
      if (!sameNumber(scoresRaw[index], expectedScore)) {
        appError(
          'VALIDATION',
          'An Order of Merit subject score does not match the authoritative calculated result.',
        );
      }
      if (includedSubjectIds.has(subjectId) && expectedScore !== null) {
        sum += expectedScore;
        counted += 1;
      }
    }
    const overallRow = overallById.get(learner._id);
    if (!overallRow?.complete || overallRow.finalPosition === null) {
      appError('VALIDATION', 'Overall class results are not complete and final.');
    }
    const total = counted === includedSubjectIds.size ? sum : null;
    if (
      !sameNumber(row.total, total) ||
      !sameNumber(row.position, overallRow.finalPosition) ||
      row.positionLabel !== ordinalLabel(overallRow.finalPosition) ||
      row.complete !== true ||
      !Array.isArray(row.missingSubjects) ||
      row.missingSubjects.length !== 0
    ) {
      appError(
        'VALIDATION',
        'An Order of Merit total or position does not match the authoritative result.',
      );
    }
    const position = overallRow.finalPosition;
    if (
      position < previousPosition ||
      (position === previousPosition && learner.fullName.localeCompare(previousName) < 0)
    ) {
      appError('VALIDATION', 'The Order of Merit rows are not in authoritative position order.');
    }
    previousPosition = position;
    previousName = learner.fullName;
  }

  return { snapshot, cls };
}
