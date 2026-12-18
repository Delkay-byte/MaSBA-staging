/**
 * Official Kpogede Community School report sheet domain rules.
 *
 * The report never introduces a second calculation engine. Subject scores,
 * totals, completion and competition ranking come from the existing
 * assessment/ranking modules. This file only selects the report's subjects,
 * maps a final score to the school's printed performance bands, and assembles
 * the frozen report data.
 */
import {
  computeSubjectResults,
  computeOverallResults,
  schemeCaMax,
  schemeExamRawMax,
  schemeTotalMax,
} from './assessment';
import type {
  AssessmentScheme,
  ClassGroup,
  Learner,
  Subject,
  SubjectResult,
  Term,
  Workspace,
} from './types';
import { isOwopSubject, owopPolicy, type OwopPolicy } from './owop';
import { ordinalLabel } from './orderOfMerit';

export { isOwopSubject, owopPolicy, isBasicOneToNine } from './owop';
export type { OwopPolicy };

export const REPORT_TEMPLATE_VERSION = 'kpcogede-report-a4-v1';
export const SCHOOL_BADGE_VERSION = 'badge-transparent-v1';

export const SCHOOL_IDENTITY = {
  name: 'Kpogede Community School',
  address: 'Post Office Box DS 690, Dansoman- Accra. Location: Off Fiagbenu Road,',
  location: 'Kpogede: Telephone Nos. 0246171391 Ghana Post VV-0093-0454 momo: 0245369048',
} as const;

export const DEFAULT_CLASS_LEVEL = 'UPPER PRIMARY';

/** Official order from the source report. The GRADE column is present in the original. */
export const STANDARD_SUBJECTS = [
  'ENGLISH LANGUAGE',
  'MATHEMATICS',
  'SCIENCE',
  'OUR WORLD OUR PEOPLE (OWOP)',
  'RELIGIOUS AND MORAL EDUCATION (RME)',
  'HISTORY',
  'COMPUTING',
  'GHANAIAN LANGUAGE',
  'FRENCH',
  'CREATIVE ARTS',
] as const;

export interface PerformanceBand {
  grade: number;
  mark: string;
  meaning: string;
  description: string;
}

/** Exact text and order from the official report. Band tests use the raw score. */
export const PERFORMANCE_BANDS: readonly PerformanceBand[] = [
  {
    grade: 1,
    mark: '80% +',
    meaning: 'ADVANCE (A)',
    description:
      'Learner exceeds core requirement in terms of knowledge, skills and core understanding: can transfer them automatically and flexibly through authentic performance tasks.',
  },
  {
    grade: 2,
    mark: '75-79%',
    meaning: 'PROFICIENT (P)',
    description:
      'Learner develops fundamental knowledge, skills and core understanding: can transfer them independently through authentic performance tasks.',
  },
  {
    grade: 3,
    mark: '70-74%',
    meaning: 'APPROACHING PROFICIENCY (AP)',
    description:
      'Learner develops fundamental knowledge and skills and core understanding: with little guidance can transfer them independently through authentic performance tasks.',
  },
  {
    grade: 4,
    mark: '65-69%',
    meaning: 'DEVELOPING (D)',
    description:
      'Learners possess the minimum knowledge and skills but need help throughout the performance of authentic task.',
  },
  {
    grade: 5,
    mark: '64% AND BELOW',
    meaning: 'BEGINNING (B)',
    description:
      'Learner is struggling with his/her understanding due to lack of essential knowledge and skills.',
  },
];

/**
 * No rounding before the boundary check. An incomplete subject has no band.
 */
export function performanceBand(total: number | null | undefined): PerformanceBand | null {
  if (total === null || total === undefined || !Number.isFinite(total)) return null;
  if (total >= 80) return PERFORMANCE_BANDS[0];
  if (total >= 75) return PERFORMANCE_BANDS[1];
  if (total >= 70) return PERFORMANCE_BANDS[2];
  if (total >= 65) return PERFORMANCE_BANDS[3];
  return PERFORMANCE_BANDS[4];
}

export function classLevelLabel(cls: ClassGroup): string {
  return cls.level?.trim() || DEFAULT_CLASS_LEVEL;
}

function canonicalSubjectName(name: string): string {
  const upper = name.trim().toUpperCase().replace(/\s+/g, ' ');
  if (upper === 'MATHS' || upper === 'MATH') return 'MATHEMATICS';
  if (
    upper === 'EWE' ||
    upper === 'GA' ||
    upper.includes('GHANAIAN LANGUAGE') ||
    upper.includes('GHANAIAN LANG')
  ) {
    return 'GHANAIAN LANGUAGE';
  }
  if (upper === 'RME' || upper.includes('RELIGIOUS AND MORAL')) {
    return 'RELIGIOUS AND MORAL EDUCATION (RME)';
  }
  if (upper === 'OWOP' || upper.includes('OUR WORLD OUR PEOPLE')) {
    return 'OUR WORLD OUR PEOPLE (OWOP)';
  }
  return upper;
}

function standardOrder(name: string): number {
  const canonical = canonicalSubjectName(name);
  const exact = STANDARD_SUBJECTS.findIndex((entry) => entry === canonical);
  if (exact >= 0) return exact;
  const partial = STANDARD_SUBJECTS.findIndex(
    (entry) => entry.includes(canonical) || canonical.includes(entry.replace(' (OWOP)', '')),
  );
  return partial >= 0 ? partial : STANDARD_SUBJECTS.length;
}

/**
 * Subjects printed on the official report. OWOP is removed entirely for the
 * report when the class policy excludes it, not merely hidden.
 */
export function reportSubjects(workspace: Workspace, cls: ClassGroup): Subject[] {
  const policy = owopPolicy(cls.level, cls.owopEnabled);
  return workspace.subjects
    .filter((subject) => subject.classId === cls.id)
    .filter((subject) => !(isOwopSubject(subject) && policy === 'excluded'))
    .sort((a, b) => standardOrder(a.name) - standardOrder(b.name) || a.name.localeCompare(b.name));
}

export interface SchemeValidation {
  ok: boolean;
  message?: string;
}

/**
 * The form is a 50/50 report. A different configuration is a template error,
 * never a silently misrepresented score.
 */
export function validateReportScheme(scheme: AssessmentScheme | undefined): SchemeValidation {
  if (!scheme) return { ok: false, message: 'The subject has no assessment scheme.' };
  const ca = schemeCaMax(scheme);
  const examRaw = schemeExamRawMax(scheme);
  if (ca !== 50 || scheme.examScaleMax !== 50 || examRaw !== 100) {
    return {
      ok: false,
      message: `Report template requires Class & Homework 50 and Examination scaled to 50 (raw 100). This subject is ${ca}/${examRaw}->${scheme.examScaleMax}.`,
    };
  }
  if (scheme.components.filter((component) => component.kind === 'exam').length !== 1) {
    return { ok: false, message: 'Exactly one examination component is required.' };
  }
  return { ok: true };
}

export interface ReportManualFields {
  attendance: string;
  outOf: string;
  attitudeConduct: string;
  interest: string;
  classTeacherRemarks: string;
  promotedTo: string;
}

export function emptyManualFields(): ReportManualFields {
  return {
    attendance: '',
    outOf: '',
    attitudeConduct: '',
    interest: '',
    classTeacherRemarks: '',
    promotedTo: '',
  };
}

export interface ReportSubjectRow {
  subjectId: string;
  name: string;
  classHomework: number | null;
  exam: number | null;
  total: number | null;
  grade: number | null;
  position: number | null;
  remark: string | null;
  complete: boolean;
  schemeError?: string;
}

export interface ReportTotalRow {
  total: number | null;
  average: number | null;
  grade: number | null;
  remark: string | null;
  complete: boolean;
  /** Canonical overall class position under the school's approved ranking policy. */
  overallPosition: number | null;
  overallPositionLabel: string;
}

export interface ReportSheetData {
  templateVersion: string;
  badgeVersion: string;
  school: typeof SCHOOL_IDENTITY;
  level: string;
  learner: Learner;
  className: string;
  term: Term | null;
  academicYear: string;
  nextTermBegins: string;
  numberOnRoll: number;
  subjects: ReportSubjectRow[];
  totals: ReportTotalRow;
  manual: ReportManualFields;
  signature: string | null;
  signatureVersion: string | null;
  issues: string[];
}

export interface BuildReportOptions {
  nextTermBegins?: string;
  signature?: string | null;
  signatureVersion?: string | null;
  manual?: ReportManualFields;
}

function positionFor(result: SubjectResult, finalized: boolean): number | null {
  return finalized ? result.finalPosition : result.provisionalPosition;
}

export function isSubjectFinalized(
  workspace: Workspace,
  subjectId: string,
  classId: string,
): boolean {
  return Object.values(workspace.finalizations).some(
    (entry) =>
      entry.scope === 'subject' &&
      entry.subjectId === subjectId &&
      entry.classId === classId &&
      !entry.reopenedAt,
  );
}

/**
 * Build the report from the authoritative workspace data. No invented marks,
 * positions or remarks. Incomplete subjects keep blanks.
 */
export function buildReportSheet(
  workspace: Workspace,
  classId: string,
  learnerId: string,
  options: BuildReportOptions = {},
): ReportSheetData | null {
  const cls = workspace.classes.find((entry) => entry.id === classId);
  const learner = workspace.learners.find(
    (entry) => entry.id === learnerId && entry.classId === classId && entry.status === 'active',
  );
  if (!cls || !learner) return null;

  const term = workspace.terms.find((entry) => entry.id === cls.termId) ?? null;
  const year =
    workspace.academicYears.find((entry) => entry.id === term?.academicYearId)?.name ?? '';
  const subjects = reportSubjects(workspace, cls);
  const issues: string[] = [];
  const rows: ReportSubjectRow[] = [];

  let sumOfTotals = 0;
  let allComplete = subjects.length > 0;

  for (const subject of subjects) {
    const scheme = workspace.schemes.find((entry) => entry.id === subject.schemeId);
    const validation = validateReportScheme(scheme);
    if (!validation.ok && validation.message) issues.push(`${subject.name}: ${validation.message}`);
    const result = computeSubjectResults(workspace, subject.id).find(
      (entry) => entry.learnerId === learnerId,
    );
    const band = result?.complete ? performanceBand(result.total) : null;
    if (result?.complete && result.total !== null) sumOfTotals += result.total;
    if (!result?.complete) allComplete = false;
    rows.push({
      subjectId: subject.id,
      name: subject.name,
      classHomework: result?.caTotal ?? null,
      exam: result?.examScaled ?? null,
      total: result?.complete && result.total !== null ? result.total : null,
      grade: band?.grade ?? null,
      position: result?.complete
        ? positionFor(result, isSubjectFinalized(workspace, subject.id, classId))
        : null,
      remark: band?.meaning ?? null,
      complete: Boolean(result?.complete),
      schemeError: validation.ok ? undefined : validation.message,
    });
  }

  const totalMax = subjects.reduce((sum, subject) => {
    const scheme = workspace.schemes.find((entry) => entry.id === subject.schemeId);
    return sum + (scheme ? schemeTotalMax(scheme) : 0);
  }, 0);
  const totalAverage = totalMax > 0 ? (sumOfTotals / totalMax) * 100 : null;
  const overall = computeOverallResults(workspace, classId);
  const overallRow = overall.results.find((entry) => entry.learnerId === learnerId);
  const overallPosition =
    allComplete && overallRow?.complete
      ? (overallRow.finalPosition ?? overallRow.provisionalPosition)
      : null;
  const totals: ReportTotalRow = {
    total: allComplete ? sumOfTotals : null,
    average: allComplete ? totalAverage : null,
    grade: allComplete ? (performanceBand(totalAverage)?.grade ?? null) : null,
    remark: allComplete ? (performanceBand(totalAverage)?.meaning ?? null) : null,
    complete: allComplete,
    overallPosition,
    overallPositionLabel: ordinalLabel(overallPosition),
  };

  const numberOnRoll = workspace.learners.filter(
    (entry) => entry.classId === classId && entry.status === 'active',
  ).length;

  return {
    templateVersion: REPORT_TEMPLATE_VERSION,
    badgeVersion: SCHOOL_BADGE_VERSION,
    school: SCHOOL_IDENTITY,
    level: classLevelLabel(cls),
    learner,
    className: cls.name,
    term,
    academicYear: year,
    nextTermBegins: options.nextTermBegins ?? '',
    numberOnRoll,
    subjects: rows,
    totals,
    manual: options.manual ?? emptyManualFields(),
    signature: options.signature ?? null,
    signatureVersion: options.signatureVersion ?? null,
    issues,
  };
}

export function canIssueReport(data: ReportSheetData): { ok: boolean; reason?: string } {
  if (data.subjects.length === 0) return { ok: false, reason: 'The report has no subjects.' };
  if (data.issues.length > 0) return { ok: false, reason: data.issues[0] };
  if (!data.subjects.every((row) => row.complete)) {
    return { ok: false, reason: 'All required subjects need complete marks before issue.' };
  }
  if (!data.manual.classTeacherRemarks.trim()) {
    return { ok: false, reason: "Class Teacher's Remarks are required." };
  }
  if (!data.signature)
    return { ok: false, reason: 'No active Head Teacher signature is configured.' };
  return { ok: true };
}
