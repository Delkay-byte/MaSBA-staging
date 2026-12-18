/**
 * Official Order of Merit class document.
 *
 * This module is a presentation layer over the authoritative results. It never
 * re-ranks learners and never invents marks:
 * - subject scores come from computeSubjectResults;
 * - positions come from computeOverallResults (competition ranking);
 * - the class roster comes from activeLearners.
 *
 * The printed TOTAL is the additive sum of the subject totals, matching the
 * school form. The position always comes from computeOverallResults and is
 * never recomputed here. When the school ranking policy is
 * SUM_OF_SUBJECT_TOTALS, that canonical result also ranks by the additive
 * total, so TOTAL and POSITION always agree.
 */
import {
  activeLearners,
  computeOverallResults,
  computeSubjectResults,
  schemeTotalMax,
} from './assessment';
import { roundScore, rankScores } from './ranking';
import { isOwopSubject, owopPolicy } from './owop';
import type { ClassGroup, Subject, Workspace } from './types';

export const ORDER_OF_MERIT_TEMPLATE_VERSION = 'masba-order-of-merit-a4-landscape-v1';
export const MIN_ORDER_OF_MERIT_ROWS = 25;
export const ORDER_OF_MERIT_ROWS_PER_PAGE = 25;

/** Normal order of the school form. Unknown subjects follow, alphabetically. */
const REFERENCE_ORDER = [
  'ENG. LANG',
  'MATHS',
  'SCIENCE',
  'OWOP',
  'RME',
  'EWE',
  'COMPTG',
  'CR. ARTS',
  'HISTORY',
  'FRENCH',
] as const;

export interface OrderOfMeritSubject {
  subjectId: string;
  name: string;
  label: string;
  includedInOverall: boolean;
  totalMax: number;
}

export interface OrderOfMeritRow {
  learnerId: string;
  learnerName: string;
  /** Aligned with the document's subject columns. Blank is null, never zero. */
  scores: (number | null)[];
  total: number | null;
  average: number | null;
  position: number | null;
  positionLabel: string;
  positionIsFinal: boolean;
  complete: boolean;
  missingSubjects: string[];
}

export interface OrderOfMeritStatus {
  official: boolean;
  reasons: string[];
}

export interface OrderOfMeritDocument {
  templateVersion: string;
  schoolName: string;
  schoolSubheading: string;
  classTitle: string;
  className: string;
  classLevel: string;
  termLabel: string;
  academicYear: string;
  numberInClass: number;
  issueDate: string;
  dateLabel: string;
  subjects: OrderOfMeritSubject[];
  rows: OrderOfMeritRow[];
  pages: OrderOfMeritRow[][];
  blankRows: number;
  status: 'draft' | 'official';
  statusReasons: string[];
  rankingPolicy: 'weighted_average' | 'sum_of_subject_totals';
  resultSignature: string;
  /** Displayed subjects that do not contribute to TOTAL. */
  excludedFromTotal: string[];
  /** False when the printed TOTAL order disagrees with the canonical position. */
  totalPositionConsistent: boolean;
  totalPositionMismatches: {
    learnerId: string;
    learnerName: string;
    total: number;
    totalRank: number;
    position: number;
  }[];
}

export interface BuildOrderOfMeritOptions {
  issueDate?: string;
  /** Authoritative school identity, when loaded from the backend. */
  schoolName?: string;
  schoolSubheading?: string;
}

function orderIndex(name: string): number {
  const upper = name.toUpperCase();
  if (upper.includes('ENGLISH')) return 0;
  if (upper.includes('MATH')) return 1;
  if (upper.includes('SCIENCE')) return 2;
  if (upper.includes('OUR WORLD OUR PEOPLE') || /\bOWOP\b/.test(upper)) return 3;
  if (upper.includes('RELIGIOUS') || /\bRME\b/.test(upper)) return 4;
  if (/\bEWE\b/.test(upper)) return 5;
  if (upper.includes('COMPUT')) return 6;
  if (upper.includes('CREATIVE')) return 7;
  if (upper.includes('HISTORY')) return 8;
  if (upper.includes('FRENCH')) return 9;
  return REFERENCE_ORDER.length;
}

export function orderOfMeritSubjectLabel(subject: Pick<Subject, 'name' | 'code'>): string {
  const index = orderIndex(subject.name);
  if (index < REFERENCE_ORDER.length) return REFERENCE_ORDER[index];
  const code = subject.code.trim().toUpperCase();
  return code || subject.name.trim().toUpperCase();
}

/**
 * Subjects printed on the Order of Merit. OWOP is removed for Basic 1-9 by the
 * curriculum policy, even when a historical OWOP subject and marks exist.
 */
export function orderOfMeritSubjects(workspace: Workspace, cls: ClassGroup): Subject[] {
  const policy = owopPolicy(cls.level, cls.owopEnabled);
  return workspace.subjects
    .filter((subject) => subject.classId === cls.id)
    .filter((subject) => !(isOwopSubject(subject) && policy === 'excluded'))
    .sort((a, b) => orderIndex(a.name) - orderIndex(b.name) || a.name.localeCompare(b.name));
}

/** Competition ordinal used by the school form: 1ST, 2ND, 2ND, 4TH, 11TH. */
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

/** Preserve decimals; never round a 84.5 result to 85. Six decimals is the
 * same precision the canonical ranking compares at, so float noise is dropped
 * without changing an official value. */
export function formatOrderOfMeritScore(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return String(roundScore(value));
}

export function todayLocalIsoDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** ISO date to the form's readable date. Invalid input stays visible as typed. */
export function orderOfMeritDateLabel(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate.trim();
  const month = Number(match[2]);
  if (month < 1 || month > 12) return isoDate.trim();
  return `${match[3]} ${MONTHS[month - 1]} ${match[1]}`;
}

export function isValidIssueDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.getFullYear() === Number(match[1]) &&
    date.getMonth() + 1 === Number(match[2]) &&
    date.getDate() === Number(match[3])
  );
}

export function termLabel(workspace: Workspace, cls: ClassGroup): string {
  const term = workspace.terms.find((entry) => entry.id === cls.termId);
  if (!term) return '';
  return term.sequence ? String(term.sequence) : term.name;
}

export function academicYearLabel(workspace: Workspace, cls: ClassGroup): string {
  const term = workspace.terms.find((entry) => entry.id === cls.termId);
  return workspace.academicYears.find((entry) => entry.id === term?.academicYearId)?.name ?? '';
}

/**
 * Class wording for the heading and the CLASS field. The class name wins. A
 * configured level that contains the name (e.g. name ONE, level BASIC ONE) is
 * the fuller school label and is used instead.
 */
export function orderOfMeritClassLabel(cls: ClassGroup): string {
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
 * Checks that the printed TOTAL order and the canonical POSITION order agree.
 * It reuses the existing competition ranking on the printed totals; it is a
 * consistency check, not another ranking engine for the official results.
 */
export function totalPositionConsistency(
  rows: Pick<OrderOfMeritRow, 'learnerId' | 'learnerName' | 'total' | 'position'>[],
): {
  consistent: boolean;
  mismatches: {
    learnerId: string;
    learnerName: string;
    total: number;
    totalRank: number;
    position: number;
  }[];
} {
  const scored = rows
    .filter(
      (row): row is typeof row & { total: number; position: number } =>
        row.total !== null && row.position !== null,
    )
    .map((row) => ({ id: row.learnerId, score: row.total }));
  const ranks = rankScores(scored);
  const mismatches = rows
    .filter(
      (row): row is typeof row & { total: number; position: number } =>
        row.total !== null && row.position !== null,
    )
    .map((row) => ({
      learnerId: row.learnerId,
      learnerName: row.learnerName,
      total: row.total,
      totalRank: ranks.get(row.learnerId) ?? -1,
      position: row.position,
    }))
    .filter((row) => row.totalRank !== row.position);
  return { consistent: mismatches.length === 0, mismatches };
}

function hashText(text: string): string {
  // FNV-1a, deterministic and dependency-free. Not a security primitive.
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Identifies the exact result set behind an issued document. A reopened and
 * corrected result changes this signature, so an old issue is clearly stale.
 */
export function orderOfMeritResultSignature(workspace: Workspace, classId: string): string {
  const cls = workspace.classes.find((entry) => entry.id === classId);
  if (!cls) return '';
  const subjects = orderOfMeritSubjects(workspace, cls);
  const overall = computeOverallResults(workspace, classId);
  const overallById = new Map(overall.results.map((result) => [result.learnerId, result]));
  const parts: string[] = [];
  for (const subject of subjects) {
    const results = computeSubjectResults(workspace, subject.id);
    for (const result of results) {
      parts.push(
        `s:${subject.id}:${result.learnerId}:${result.total ?? ''}:${result.complete ? 1 : 0}`,
      );
    }
  }
  for (const result of overall.results) {
    parts.push(
      `o:${result.learnerId}:${result.average ?? ''}:${result.total ?? ''}:${result.finalPosition ?? ''}:${result.provisionalPosition ?? ''}:${result.complete ? 1 : 0}`,
    );
  }
  parts.push(`p:${workspace.settings.rankingPolicy ?? 'weighted_average'}`);
  const finalizations = Object.values(workspace.finalizations)
    .filter((entry) => entry.classId === classId)
    .map(
      (entry) =>
        `${entry.scope}:${entry.subjectId ?? ''}:${entry.finalizedAt}:${entry.reopenedAt ?? ''}`,
    )
    .sort();
  parts.push(...finalizations.map((entry) => `f:${entry}`));
  const overallByIdEntries = [...overallById.keys()].sort();
  parts.push(`l:${overallByIdEntries.join(',')}`);
  return hashText(parts.join('|'));
}

export function orderOfMeritStatus(
  workspace: Workspace,
  classId: string,
  schoolNameOverride?: string,
): OrderOfMeritStatus {
  const cls = workspace.classes.find((entry) => entry.id === classId);
  const reasons: string[] = [];
  if (!cls) return { official: false, reasons: ['The class does not exist.'] };
  const subjects = orderOfMeritSubjects(workspace, cls);
  const learners = activeLearners(workspace, classId);
  if (subjects.length === 0) reasons.push('No subjects are configured for this class.');
  if (learners.length === 0) reasons.push('No active learners are enrolled in this class.');

  const overall = computeOverallResults(workspace, classId);
  if (overall.blockingReason === 'fewer-than-two-subjects') {
    reasons.push('Overall positions need at least two required subjects.');
  } else if (overall.blockingReason === 'incomplete-results') {
    const incomplete = overall.results.filter((result) => !result.complete).length;
    reasons.push(
      `${incomplete} learner${incomplete === 1 ? '' : 's'} still have missing marks for required subjects.`,
    );
  }

  const overallFinalization = Object.values(workspace.finalizations).find(
    (entry) => entry.scope === 'overall' && entry.classId === classId && !entry.reopenedAt,
  );
  if (!overallFinalization) reasons.push('Overall class results are not finalized.');

  const unfinalizedSubjects = subjects
    .filter((subject) => subject.includeInOverall)
    .filter(
      (subject) =>
        !Object.values(workspace.finalizations).some(
          (entry) =>
            entry.scope === 'subject' &&
            entry.subjectId === subject.id &&
            entry.classId === classId &&
            !entry.reopenedAt,
        ),
    )
    .map((subject) => subject.name);
  if (unfinalizedSubjects.length > 0) {
    reasons.push(`Subject results are not finalized: ${unfinalizedSubjects.join(', ')}.`);
  }

  const schoolName = (schoolNameOverride ?? workspace.settings.schoolName).trim();
  if (!schoolName) reasons.push('The school name is not configured in Settings.');

  return { official: reasons.length === 0, reasons };
}

export function buildOrderOfMerit(
  workspace: Workspace,
  classId: string,
  options: BuildOrderOfMeritOptions = {},
): OrderOfMeritDocument | null {
  const cls = workspace.classes.find((entry) => entry.id === classId);
  if (!cls) return null;
  const subjects = orderOfMeritSubjects(workspace, cls);
  const learners = activeLearners(workspace, classId);
  const overall = computeOverallResults(workspace, classId);
  const overallById = new Map(overall.results.map((result) => [result.learnerId, result]));
  const subjectResults = new Map(
    subjects.map((subject) => [
      subject.id,
      new Map(
        computeSubjectResults(workspace, subject.id).map((result) => [result.learnerId, result]),
      ),
    ]),
  );
  const status = orderOfMeritStatus(workspace, classId, options.schoolName);
  const includedSubjects = subjects.filter((subject) => subject.includeInOverall);

  const rows: OrderOfMeritRow[] = learners.map((learner) => {
    const overallResult = overallById.get(learner.id);
    const scores = subjects.map((subject) => {
      const result = subjectResults.get(subject.id)?.get(learner.id);
      return result?.complete && result.total !== null ? result.total : null;
    });
    const missingSubjects = includedSubjects
      .filter((subject) => {
        const result = subjectResults.get(subject.id)?.get(learner.id);
        return !result?.complete || result.total === null;
      })
      .map((subject) => subject.name);
    const complete = missingSubjects.length === 0;
    let total: number | null = null;
    if (complete) {
      let sum = 0;
      for (const subject of includedSubjects) {
        const index = subjects.findIndex((entry) => entry.id === subject.id);
        const value = scores[index] ?? null;
        if (value === null) {
          sum = Number.NaN;
          break;
        }
        sum += value;
      }
      total = Number.isFinite(sum) ? roundScore(sum) : null;
    }
    const position = overallResult?.complete
      ? (overallResult.finalPosition ?? overallResult.provisionalPosition)
      : null;
    return {
      learnerId: learner.id,
      learnerName: learner.fullName,
      scores,
      total,
      average: overallResult?.average ?? null,
      position,
      positionLabel: ordinalLabel(position),
      positionIsFinal:
        overallResult?.finalPosition !== null && overallResult?.finalPosition !== undefined,
      complete,
      missingSubjects,
    };
  });

  rows.sort((a, b) => {
    const pa = a.position ?? Number.MAX_SAFE_INTEGER;
    const pb = b.position ?? Number.MAX_SAFE_INTEGER;
    if (pa !== pb) return pa - pb;
    return a.learnerName.localeCompare(b.learnerName);
  });

  const pages: OrderOfMeritRow[][] = [];
  if (rows.length === 0) {
    pages.push([]);
  } else {
    for (let index = 0; index < rows.length; index += ORDER_OF_MERIT_ROWS_PER_PAGE) {
      pages.push(rows.slice(index, index + ORDER_OF_MERIT_ROWS_PER_PAGE));
    }
  }
  // A small class keeps the reference form's tall table with genuine blank rows.
  // Continuation pages are not padded.
  const blankRows =
    pages.length === 1 && rows.length < MIN_ORDER_OF_MERIT_ROWS
      ? MIN_ORDER_OF_MERIT_ROWS - rows.length
      : 0;

  const issueDate = options.issueDate ?? todayLocalIsoDate();
  const schoolName = (options.schoolName ?? workspace.settings.schoolName).trim();
  const schoolSubheading = (
    options.schoolSubheading ??
    workspace.settings.schoolSubheading ??
    ''
  ).trim();
  const classLabel = orderOfMeritClassLabel(cls);
  const consistency = totalPositionConsistency(rows);
  const statusReasons = [...status.reasons];
  if (!consistency.consistent) {
    statusReasons.push(
      'TOTAL and POSITION IN CLASS do not agree for this class. The school must decide which result is authoritative before official issue.',
    );
  }
  const official = status.official && consistency.consistent;
  const rankingPolicy =
    workspace.settings.rankingPolicy === 'sum_of_subject_totals'
      ? 'sum_of_subject_totals'
      : 'weighted_average';

  return {
    templateVersion: ORDER_OF_MERIT_TEMPLATE_VERSION,
    rankingPolicy,
    schoolName,
    schoolSubheading,
    classTitle: `ORDER OF MERIT ${classLabel.toUpperCase()}`,
    className: classLabel,
    classLevel: cls.level,
    termLabel: termLabel(workspace, cls),
    academicYear: academicYearLabel(workspace, cls),
    numberInClass: learners.length,
    issueDate,
    dateLabel: orderOfMeritDateLabel(issueDate),
    subjects: subjects.map((subject) => ({
      subjectId: subject.id,
      name: subject.name,
      label: orderOfMeritSubjectLabel(subject),
      includedInOverall: subject.includeInOverall,
      totalMax: (() => {
        const scheme = workspace.schemes.find((entry) => entry.id === subject.schemeId);
        return scheme ? schemeTotalMax(scheme) : 0;
      })(),
    })),
    rows,
    pages,
    blankRows,
    status: official ? 'official' : 'draft',
    statusReasons,
    resultSignature: orderOfMeritResultSignature(workspace, classId),
    excludedFromTotal: subjects
      .filter((subject) => !subject.includeInOverall)
      .map((subject) => subject.name),
    totalPositionConsistent: consistency.consistent,
    totalPositionMismatches: consistency.mismatches,
  };
}
