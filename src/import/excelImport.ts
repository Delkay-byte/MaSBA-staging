import * as XLSX from 'xlsx';
import type {
  AssessmentComponent,
  AssessmentScheme,
  Learner,
  MarkEntry,
  Subject,
  Workspace,
} from '../domain/types';
import { markKey } from '../domain/types';
import { isBasicOneToNine, isOwopSubjectName } from '../domain/owop';
import { newId, normalizeName, nowIso } from '../domain/ids';
import { canonicalMarkValue, hasAtMostDecimalPlaces } from '../../convex/lib/assessment';
import { normalizeAdmissionNumber } from '../domain/admissionNumbers';

export interface ParsedComponent {
  name: string;
  max: number;
  kind: 'ca' | 'exam';
  columnIndex: number;
  header: string;
}

export interface ParsedMark {
  componentColumnIndex: number;
  componentName: string;
  /** Original spreadsheet value, kept for correction display. */
  raw: unknown;
  value: number | null;
  issue?: string;
}

export interface ParsedLearnerRow {
  rowNumber: number;
  name: string;
  /** Optional canonical MaSBA learner ID column in compatible workbooks. */
  learnerId?: string;
  /** Optional admission number column. */
  admissionNumber?: string;
  marks: Record<number, ParsedMark>;
  gender: 'boy' | 'girl' | 'unspecified';
  issues: string[];
}

export interface ParsedExcludedRow {
  rowNumber: number;
  label: string;
  reason: 'summary' | 'note';
}

export interface ParsedSheet {
  sheetName: string;
  subjectName: string;
  className: string;
  termName: string;
  teacherName: string;
  headerRow: number;
  components: ParsedComponent[];
  genderColumnIndex?: number;
  learnerIdColumnIndex?: number;
  admissionColumnIndex?: number;
  learners: ParsedLearnerRow[];
  /** Non-learner summary/note rows detected below the header. */
  excludedRows: ParsedExcludedRow[];
  warnings: string[];
  fingerprint: string;
  duplicateOf?: string;
}

export interface RosterIssue {
  kind: 'possible-spelling' | 'missing-from-sheet' | 'extra-in-sheet';
  names: string[];
  sheets: string[];
  suggestion: string;
}

export interface ImportAnalysis {
  fileName: string;
  sheets: ParsedSheet[];
  masterNames: string[];
  rosterIssues: RosterIssue[];
  errors: string[];
  warnings: string[];
}

export type LearnerMatchMethod = 'id' | 'admission' | 'name' | 'manual';

export interface LearnerCandidate {
  id: string;
  fullName: string;
  admissionNumber?: string;
}

export interface LearnerRowMatch {
  rowNumber: number;
  workbookName: string;
  learnerId?: string;
  admissionNumber?: string;
  status: 'matched' | 'ambiguous' | 'unmatched';
  matchedLearnerId?: string;
  matchedName?: string;
  method?: LearnerMatchMethod;
  candidates: LearnerCandidate[];
  reason?: string;
}

export interface SheetImportPreview {
  sheetName: string;
  subjectName: string;
  matches: LearnerRowMatch[];
  duplicateRows: { rowNumber: number; duplicateOfRow: number; learnerName: string }[];
  marksReady: number;
  marksInvalid: number;
  newMarks: number;
  existingMarksUpdated: number;
  existingSubjectId?: string;
}

const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/g; // eslint-disable-line no-control-regex -- spreadsheet cells may contain control characters

export function cleanCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim();
}

function headerText(value: unknown): string {
  return cleanCell(value).toUpperCase();
}

function headerKey(value: unknown): string {
  return headerText(value).replace(/[^A-Z0-9]/g, '');
}

function parseMax(header: string): number | null {
  const match = header.match(/\(\s*\/\s*(\d+(?:\.\d+)?)\s*\)/);
  return match ? Number(match[1]) : null;
}

function cleanComponentName(header: string): string {
  return cleanCell(header)
    .replace(/\(\s*\/\s*\d+(?:\.\d+)?\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function findIdentityColumn(headerRow: unknown[], keys: string[]): number | undefined {
  const index = headerRow.findIndex((cell) => keys.includes(headerKey(cell)));
  return index === -1 ? undefined : index;
}

function parseHeaderColumns(row: unknown[]): ParsedComponent[] {
  const components: ParsedComponent[] = [];
  row.forEach((cell, columnIndex) => {
    if (columnIndex === 0) return;
    const upper = headerText(cell);
    if (!upper) return;
    if (upper.includes('POSITION')) return;
    if (upper.includes('TOTAL')) return;
    if (upper.includes('SCALED')) return;
    if (upper.includes('CONTINUOUS') && upper.includes('ASSESSMENT')) return;
    if (upper.includes('STUDENT NAME')) return;
    if (upper.includes('ADMISSION')) return;
    if (
      upper.includes('LEARNER ID') ||
      upper.includes('STUDENT ID') ||
      upper.includes('MASBA ID')
    ) {
      return;
    }

    const max = parseMax(upper);
    if (max === null) return;

    const isExam = upper.includes('EXAM') || upper.includes('TERMINAL');
    components.push({
      name:
        cleanComponentName(cell as string) ||
        (isExam ? 'Terminal Exam' : `Component ${columnIndex}`),
      max,
      kind: isExam ? 'exam' : 'ca',
      columnIndex,
      header: cleanCell(cell),
    });
  });
  return components;
}

/** Only an unambiguously labelled column is treated as gender. Never infer from a name. */
export function findGenderColumn(headerRow: unknown[]): number | undefined {
  const index = headerRow.findIndex((cell) => {
    const upper = headerText(cell);
    return upper === 'GENDER' || upper === 'SEX' || upper === 'BOY/GIRL' || upper === 'GIRL/BOY';
  });
  return index === -1 ? undefined : index;
}

/** Deterministic mapping. Unknown and blank values stay unspecified for correction. */
export function parseGenderCell(raw: unknown): 'boy' | 'girl' | 'unspecified' {
  const value = cleanCell(raw).toLowerCase();
  if (value === 'male' || value === 'm' || value === 'boy' || value === 'b') return 'boy';
  if (value === 'female' || value === 'f' || value === 'girl' || value === 'g') return 'girl';
  return 'unspecified';
}

function parseNumericValue(value: number): { value: number | null; issue?: string } {
  if (!Number.isFinite(value)) return { value: null, issue: 'Not a valid number.' };
  if (!hasAtMostDecimalPlaces(value, 2)) {
    return { value: null, issue: 'Use at most 2 decimal places.' };
  }
  return { value: canonicalMarkValue(value, 2) };
}

function parseNumber(raw: unknown): { value: number | null; issue?: string } {
  if (raw === null || raw === undefined || raw === '') return { value: null };
  if (typeof raw === 'number') return parseNumericValue(raw);
  const text = cleanCell(raw);
  if (text === '') return { value: null };
  const numeric = Number(text.replace(',', '.'));
  if (!Number.isFinite(numeric)) return { value: null, issue: `"${text}" is not a number.` };
  return parseNumericValue(numeric);
}

function validateCorrectedValue(value: number | null, max: number): string | undefined {
  if (value === null) return undefined;
  if (!Number.isFinite(value)) return 'Not a valid number.';
  if (value < 0 || value > max) return `Mark ${value} is outside 0–${max}.`;
  if (!hasAtMostDecimalPlaces(value, 2)) return 'Use at most 2 decimal places.';
  return undefined;
}

function fingerprintOf(learners: ParsedLearnerRow[]): string {
  return JSON.stringify(
    learners.map((learner) => [
      normalizeName(learner.name),
      Object.values(learner.marks).map((mark) => mark.value),
    ]),
  );
}

function findMetadata(rows: unknown[][], label: string): string {
  for (const row of rows.slice(0, 12)) {
    for (let column = 0; column < row.length - 1; column += 1) {
      if (headerText(row[column]) === label.toUpperCase()) {
        const value = cleanCell(row[column + 1]);
        if (value) return value;
      }
    }
  }
  return '';
}

const SUMMARY_LABEL =
  /^(total|totals|subtotal|average|avg|mean|class\s+(average|total|summary)|summary)\b/i;
const NOTE_LABEL =
  /^(legend|class list|synthetic qa data|notes?|remarks?|end of (sheet|list|data))\b/i;
const TERMINATING_NOTE = /^(legend|class list)\b/i;

function classifyNonLearnerRow(name: string): 'summary' | 'note' | null {
  if (SUMMARY_LABEL.test(name)) return 'summary';
  if (NOTE_LABEL.test(name)) return 'note';
  return null;
}

export function parseWorkbook(buffer: ArrayBuffer | Uint8Array, fileName: string): ImportAnalysis {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheets: ParsedSheet[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const worksheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
      header: 1,
      raw: true,
      defval: null,
    });
    const headerRowIndex = rows.findIndex((row) =>
      row.some((cell) => headerText(cell) === 'STUDENT NAME'),
    );
    if (headerRowIndex === -1) {
      warnings.push(`Sheet "${sheetName}" has no Student Name header and was not imported.`);
      continue;
    }

    const headerRow = rows[headerRowIndex];
    const components = parseHeaderColumns(headerRow);
    const genderColumnIndex = findGenderColumn(headerRow);
    const admissionColumnIndex = findIdentityColumn(headerRow, [
      'ADMISSIONNO',
      'ADMISSIONNUMBER',
      'ADMISSIONNUM',
      'ADMNO',
      'ADMISSION',
      'ADMISSIONNUMBERNO',
    ]);
    const learnerIdColumnIndex = findIdentityColumn(headerRow, [
      'LEARNERID',
      'STUDENTID',
      'MASBAID',
      'MASTERID',
      'CLIENTID',
    ]);
    if (components.length === 0) {
      warnings.push(`Sheet "${sheetName}" has no assessment columns with maximum marks.`);
      continue;
    }
    if (components.filter((c) => c.kind === 'exam').length === 0) {
      warnings.push(`Sheet "${sheetName}" has no terminal examination column.`);
    }

    const learners: ParsedLearnerRow[] = [];
    const excludedRows: ParsedExcludedRow[] = [];
    let missingGender = 0;
    for (let index = headerRowIndex + 1; index < rows.length; index += 1) {
      const row = rows[index];
      const name = cleanCell(row[0]);
      if (!name) continue;
      const nonLearner = classifyNonLearnerRow(name);
      if (nonLearner) {
        excludedRows.push({
          rowNumber: index + 1,
          label: name.length > 120 ? `${name.slice(0, 120)}…` : name,
          reason: nonLearner,
        });
        if (TERMINATING_NOTE.test(name)) break;
        continue;
      }
      if (learners.length >= 5000) {
        errors.push(`Sheet "${sheetName}" has more than 5000 learner rows. Import stopped.`);
        break;
      }
      const issues: string[] = [];
      const marks: Record<number, ParsedMark> = {};
      for (const component of components) {
        const raw = row[component.columnIndex];
        const parsed = parseNumber(raw);
        let issue = parsed.issue;
        if (parsed.value !== null && (parsed.value < 0 || parsed.value > component.max)) {
          issue = `Mark ${parsed.value} is outside 0–${component.max}.`;
        }
        if (issue) issues.push(`${component.name}: ${issue}`);
        marks[component.columnIndex] = {
          componentColumnIndex: component.columnIndex,
          componentName: component.name,
          raw,
          value: parsed.value,
          issue,
        };
      }
      const gender =
        genderColumnIndex === undefined ? 'unspecified' : parseGenderCell(row[genderColumnIndex]);
      if (gender === 'unspecified') missingGender += 1;
      const learnerId =
        learnerIdColumnIndex === undefined ? '' : cleanCell(row[learnerIdColumnIndex]);
      const admissionNumber =
        admissionColumnIndex === undefined
          ? ''
          : cleanCell(row[admissionColumnIndex]).replace(/\s+/g, ' ').trim();
      learners.push({
        rowNumber: index + 1,
        name,
        ...(learnerId ? { learnerId } : {}),
        ...(admissionNumber ? { admissionNumber } : {}),
        marks,
        gender,
        issues,
      });
    }

    if (missingGender > 0) {
      warnings.push(
        `${missingGender} learner(s) have a missing or unrecognised gender. Set Boy or Girl on the Learners page before using group analysis.`,
      );
    }

    if (learners.length === 0) {
      warnings.push(`Sheet "${sheetName}" has a header but no learner rows.`);
      continue;
    }

    const subjectName =
      findMetadata(rows, 'Subject') || cleanCell(sheetName).replace(/\s*\d+$/, '') || sheetName;
    sheets.push({
      sheetName,
      subjectName: subjectName.trim(),
      className: findMetadata(rows, 'Class'),
      termName: findMetadata(rows, 'Term'),
      teacherName: findMetadata(rows, 'Teacher Name'),
      headerRow: headerRowIndex + 1,
      components,
      genderColumnIndex,
      ...(learnerIdColumnIndex !== undefined ? { learnerIdColumnIndex } : {}),
      ...(admissionColumnIndex !== undefined ? { admissionColumnIndex } : {}),
      learners,
      excludedRows,
      warnings: [],
      fingerprint: fingerprintOf(learners),
    });
  }

  if (sheets.length === 0) {
    errors.push('No usable subject worksheets were found in this workbook.');
  }

  // Duplicate worksheets are reported, never silently discarded.
  const byFingerprint = new Map<string, string>();
  for (const sheet of sheets) {
    const existing = byFingerprint.get(sheet.fingerprint);
    if (existing) {
      sheet.duplicateOf = existing;
      warnings.push(
        `Sheet "${sheet.sheetName}" duplicates "${existing}" (same learners and marks). Choose whether to merge, keep as a separate subject or skip it.`,
      );
    } else {
      byFingerprint.set(sheet.fingerprint, sheet.sheetName);
    }
  }

  // Master roster by exact normalized name. Differences are reported as suggestions only.
  const allNames = new Map<string, { display: string; sheets: Set<string> }>();
  for (const sheet of sheets) {
    for (const learner of sheet.learners) {
      const key = normalizeName(learner.name);
      const entry = allNames.get(key) ?? { display: learner.name, sheets: new Set<string>() };
      entry.sheets.add(sheet.sheetName);
      allNames.set(key, entry);
    }
  }
  const masterNames = [...allNames.values()]
    .map((entry) => entry.display)
    .sort((a, b) => a.localeCompare(b));

  const rosterIssues: RosterIssue[] = [];
  const masterKeys = new Set(allNames.keys());
  const keySheets = new Map<string, Set<string>>();
  for (const sheet of sheets) {
    for (const learner of sheet.learners) {
      const key = normalizeName(learner.name);
      const set = keySheets.get(key) ?? new Set<string>();
      set.add(sheet.sheetName);
      keySheets.set(key, set);
    }
  }
  const reportedPairs = new Set<string>();
  for (const sheet of sheets) {
    const sheetKeys = new Set(sheet.learners.map((l) => normalizeName(l.name)));
    for (const learner of sheet.learners) {
      const key = normalizeName(learner.name);
      if ((keySheets.get(key)?.size ?? 0) > 1) continue;
      const candidates = [...masterKeys]
        .filter((candidate) => candidate !== key && !keySheets.get(candidate)?.has(sheet.sheetName))
        .map((candidate) => ({ candidate, distance: levenshtein(key, candidate) }))
        .filter((item) => item.distance > 0 && item.distance <= 3)
        .sort((a, b) => a.distance - b.distance);
      const pairKey = `${key}::${candidates[0]?.candidate ?? ''}`;
      if (candidates.length && reportedPairs.has(pairKey)) continue;
      if (candidates.length) reportedPairs.add(pairKey);
      if (candidates.length) {
        const display = allNames.get(candidates[0].candidate)?.display ?? candidates[0].candidate;
        rosterIssues.push({
          kind: 'possible-spelling',
          names: [learner.name, display],
          sheets: [sheet.sheetName],
          suggestion: `"${learner.name}" on ${sheet.sheetName} may be the same learner as "${display}". Confirm before merging.`,
        });
      }
    }
    for (const key of masterKeys) {
      if (!sheetKeys.has(key)) {
        const display = allNames.get(key)?.display ?? key;
        rosterIssues.push({
          kind: 'missing-from-sheet',
          names: [display],
          sheets: [sheet.sheetName],
          suggestion: `"${display}" is not listed on ${sheet.sheetName}.`,
        });
      }
    }
  }

  return { fileName, sheets, masterNames, rosterIssues, errors, warnings };
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

function toCandidate(learner: Learner): LearnerCandidate {
  return {
    id: learner.id,
    fullName: learner.fullName,
    ...(learner.admissionNumber ? { admissionNumber: learner.admissionNumber } : {}),
  };
}

/**
 * Matches workbook learner rows against the existing class roster.
 * Priority: canonical learner ID, admission number, exact full name.
 * Ambiguous names and unmatched rows require manual confirmation; nothing is
 * created automatically and row order is never used as identity.
 */
export function matchSheetLearners(
  workspace: Workspace,
  classId: string,
  sheet: ParsedSheet,
  manualAssignments: Record<number, string> = {},
): LearnerRowMatch[] {
  const roster = workspace.learners.filter(
    (learner) => learner.classId === classId && learner.status === 'active',
  );
  const byId = new Map(roster.map((learner) => [learner.id, learner] as const));
  const byMasterId = new Map(
    roster.map((learner) => [learner.masterId || learner.id, learner] as const),
  );
  const byAdmission = new Map<string, Learner>();
  for (const learner of roster) {
    if (!learner.admissionNumber) continue;
    const key = normalizeAdmissionNumber(learner.admissionNumber);
    if (!byAdmission.has(key)) byAdmission.set(key, learner);
  }
  const byName = new Map<string, Learner[]>();
  for (const learner of roster) {
    const key = normalizeName(learner.fullName);
    const rows = byName.get(key) ?? [];
    rows.push(learner);
    byName.set(key, rows);
  }

  return sheet.learners.map((row) => {
    const base = {
      rowNumber: row.rowNumber,
      workbookName: row.name,
      ...(row.learnerId ? { learnerId: row.learnerId } : {}),
      ...(row.admissionNumber ? { admissionNumber: row.admissionNumber } : {}),
    };
    const manualId = manualAssignments[row.rowNumber];
    if (manualId) {
      const learner = byId.get(manualId);
      if (!learner) {
        return {
          ...base,
          status: 'unmatched' as const,
          candidates: roster.map(toCandidate),
          reason: 'The manually selected learner is not on this class roster.',
        };
      }
      return {
        ...base,
        status: 'matched' as const,
        matchedLearnerId: learner.id,
        matchedName: learner.fullName,
        method: 'manual' as const,
        candidates: [toCandidate(learner)],
      };
    }
    if (row.learnerId) {
      const learner = byId.get(row.learnerId) ?? byMasterId.get(row.learnerId);
      if (learner) {
        return {
          ...base,
          status: 'matched' as const,
          matchedLearnerId: learner.id,
          matchedName: learner.fullName,
          method: 'id' as const,
          candidates: [toCandidate(learner)],
        };
      }
    }
    const admissionKey = row.admissionNumber ? normalizeAdmissionNumber(row.admissionNumber) : '';
    if (admissionKey) {
      const learner = byAdmission.get(admissionKey);
      if (learner) {
        return {
          ...base,
          status: 'matched' as const,
          matchedLearnerId: learner.id,
          matchedName: learner.fullName,
          method: 'admission' as const,
          candidates: [toCandidate(learner)],
        };
      }
    }
    const nameKey = normalizeName(row.name);
    const nameMatches = byName.get(nameKey) ?? [];
    if (nameMatches.length === 1) {
      const learner = nameMatches[0]!;
      return {
        ...base,
        status: 'matched' as const,
        matchedLearnerId: learner.id,
        matchedName: learner.fullName,
        method: 'name' as const,
        candidates: [toCandidate(learner)],
      };
    }
    if (nameMatches.length > 1) {
      return {
        ...base,
        status: 'ambiguous' as const,
        candidates: nameMatches.map(toCandidate),
        reason: `More than one learner in this class is named "${row.name}". Choose the correct learner.`,
      };
    }
    const attempted: string[] = [];
    if (row.learnerId) attempted.push(`learner ID ${row.learnerId}`);
    if (row.admissionNumber) attempted.push(`admission number ${row.admissionNumber}`);
    attempted.push(`name ${row.name}`);
    return {
      ...base,
      status: 'unmatched' as const,
      candidates: roster.map(toCandidate),
      reason: `No active learner in this class matches ${attempted.join(', ')}.`,
    };
  });
}

export function duplicateMatchedRows(
  matches: LearnerRowMatch[],
): { rowNumber: number; duplicateOfRow: number; learnerName: string }[] {
  const seen = new Map<string, number>();
  const duplicates: { rowNumber: number; duplicateOfRow: number; learnerName: string }[] = [];
  for (const match of matches) {
    if (match.status !== 'matched' || !match.matchedLearnerId) continue;
    const first = seen.get(match.matchedLearnerId);
    if (first === undefined) {
      seen.set(match.matchedLearnerId, match.rowNumber);
    } else {
      duplicates.push({
        rowNumber: match.rowNumber,
        duplicateOfRow: first,
        learnerName: match.matchedName ?? match.workbookName,
      });
    }
  }
  return duplicates;
}

export function previewSheetImport(
  workspace: Workspace,
  classId: string,
  sheet: ParsedSheet,
  subjectName: string,
  manualAssignments: Record<number, string> = {},
): SheetImportPreview {
  const matches = matchSheetLearners(workspace, classId, sheet, manualAssignments);
  const duplicateRows = duplicateMatchedRows(matches);
  const duplicateRowNumbers = new Set(duplicateRows.map((row) => row.rowNumber));
  const existingSubject = workspace.subjects.find(
    (subject) =>
      subject.classId === classId && normalizeName(subject.name) === normalizeName(subjectName),
  );
  const existingScheme = existingSubject
    ? workspace.schemes.find((scheme) => scheme.id === existingSubject.schemeId)
    : undefined;
  const matchByRow = new Map(matches.map((match) => [match.rowNumber, match]));
  let marksReady = 0;
  let marksInvalid = 0;
  let newMarks = 0;
  let existingMarksUpdated = 0;
  for (const row of sheet.learners) {
    const match = matchByRow.get(row.rowNumber);
    for (const component of sheet.components) {
      const mark = row.marks[component.columnIndex];
      if (!mark) continue;
      if (mark.issue) {
        marksInvalid += 1;
        continue;
      }
      if (mark.value === null) continue;
      marksReady += 1;
      if (
        existingSubject &&
        match?.status === 'matched' &&
        match.matchedLearnerId &&
        !duplicateRowNumbers.has(row.rowNumber)
      ) {
        const schemeComponent = existingScheme?.components.find((item) => {
          if (item.max !== component.max) return false;
          if (component.kind === 'exam') return item.kind === 'exam';
          return normalizeName(item.name) === normalizeName(component.name);
        });
        if (schemeComponent) {
          const key = markKey(existingSubject.id, match.matchedLearnerId, schemeComponent.id);
          const existing = workspace.marks[key];
          if (existing && existing.value !== mark.value) existingMarksUpdated += 1;
          else if (!existing) newMarks += 1;
        } else {
          newMarks += 1;
        }
      } else if (!existingSubject) {
        newMarks += 1;
      }
    }
  }
  return {
    sheetName: sheet.sheetName,
    subjectName,
    matches,
    duplicateRows,
    marksReady,
    marksInvalid,
    newMarks,
    existingMarksUpdated,
    ...(existingSubject ? { existingSubjectId: existingSubject.id } : {}),
  };
}

export function correctParsedMark(
  analysis: ImportAnalysis,
  sheetName: string,
  rowNumber: number,
  columnIndex: number,
  value: number | null,
): ImportAnalysis {
  return correctParsedMarkText(
    analysis,
    sheetName,
    rowNumber,
    columnIndex,
    value === null ? '' : String(value),
  );
}

/** Updates a mark from the teacher's correction input, preserving raw text while invalid. */
export function correctParsedMarkText(
  analysis: ImportAnalysis,
  sheetName: string,
  rowNumber: number,
  columnIndex: number,
  text: string,
): ImportAnalysis {
  return {
    ...analysis,
    sheets: analysis.sheets.map((sheet) => {
      if (sheet.sheetName !== sheetName) return sheet;
      const component = sheet.components.find((c) => c.columnIndex === columnIndex);
      return {
        ...sheet,
        learners: sheet.learners.map((learner) => {
          if (learner.rowNumber !== rowNumber) return learner;
          const mark = learner.marks[columnIndex];
          if (!mark || !component) return learner;
          const trimmed = text.trim();
          let value: number | null = null;
          let issue: string | undefined;
          if (trimmed !== '') {
            const numeric = Number(trimmed.replace(',', '.'));
            if (!Number.isFinite(numeric)) {
              issue = `"${trimmed}" is not a number.`;
            } else {
              value = canonicalMarkValue(numeric, 2);
              issue = validateCorrectedValue(numeric, component.max);
              if (issue) value = null;
            }
          }
          const marks = {
            ...learner.marks,
            [columnIndex]: { ...mark, raw: text, value, issue },
          };
          return {
            ...learner,
            marks,
            issues: Object.values(marks)
              .map((m) => (m.issue ? `${m.componentName}: ${m.issue}` : ''))
              .filter(Boolean),
          };
        }),
      };
    }),
  };
}

export interface SheetResolution {
  sheetName: string;
  include: boolean;
  subjectName: string;
  /** sheet learner name -> master learner name (legacy compatibility) */
  nameAssignments: Record<string, string>;
  /** sheet row number -> existing canonical learner ID (preferred). */
  rowAssignments?: Record<number, string>;
}

export interface ImportCommitOptions {
  classId?: string;
  /** @deprecated Marks import no longer creates classes. Kept for call compatibility. */
  className?: string;
  /** @deprecated Marks import no longer creates classes. Kept for call compatibility. */
  termName?: string;
  teacherName?: string;
  schoolName?: string;
  /** @deprecated Every learner row must match the selected existing class roster. */
  requireExistingRoster?: boolean;
  /** Reuse subjects already configured in the target class instead of adding duplicates. */
  reuseExistingSubjects?: boolean;
  /** Authenticated account or teacher name performing the upload. */
  uploadedByName?: string;
  /** Teacher who prepared the workbook when uploaded on their behalf. */
  onBehalfOf?: string;
}

export interface ImportCommitResult {
  workspace: Workspace;
  summary: {
    learners: number;
    subjects: number;
    marks: number;
    skippedSheets: string[];
  };
}

function uniqueSubjectCode(workspace: Workspace, classId: string, name: string): string {
  const base =
    name
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 3)
      .toUpperCase() || 'SUB';
  const used = new Set(
    workspace.subjects
      .filter((subject) => subject.classId === classId)
      .map((subject) => subject.code.toUpperCase()),
  );
  if (!used.has(base)) return base;
  for (let index = 2; index < 100; index += 1) {
    const candidate = `${base.slice(0, 2)}${String(index).padStart(2, '0')}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${base.slice(0, 1)}${newId('x').slice(-4).toUpperCase()}`;
}

/**
 * Commits only after the teacher confirms. The source workbook is never
 * modified and the target class must already exist with its learners.
 */
export function commitImport(
  base: Workspace,
  analysis: ImportAnalysis,
  resolutions: SheetResolution[],
  options: ImportCommitOptions = {},
): ImportCommitResult {
  const timestamp = nowIso();
  const workspace: Workspace = structuredClone(base);
  const included = resolutions.filter((r) => r.include);
  if (included.length === 0) throw new Error('Select at least one worksheet to import.');

  const classId = options.classId ?? workspace.settings.activeClassId ?? workspace.classes[0]?.id;
  if (!classId || !workspace.classes.some((cls) => cls.id === classId)) {
    throw new Error(
      'Choose an existing class first. The marks importer does not create classes or learners; create the class and roster in class setup.',
    );
  }

  let markCount = 0;
  const importedLearnerIds = new Set<string>();
  const subjectsByName = new Map(
    workspace.subjects
      .filter((subject) => subject.classId === classId)
      .map((subject) => [normalizeName(subject.name), subject] as const),
  );
  const targetClass = workspace.classes.find((cls) => cls.id === classId);
  for (const resolution of included) {
    if (
      targetClass &&
      isBasicOneToNine(targetClass.level) &&
      isOwopSubjectName(resolution.subjectName)
    ) {
      throw new Error('Our World Our People (OWOP) is not assessed in Basic 1-9.');
    }
  }
  for (const resolution of included) {
    const sheet = analysis.sheets.find((s) => s.sheetName === resolution.sheetName);
    if (!sheet) throw new Error(`Worksheet ${resolution.sheetName} was not found in the workbook.`);
    if (sheet.learners.some((row) => row.issues.length > 0)) {
      throw new Error(
        `Worksheet ${sheet.sheetName} still has invalid marks. Correct them before importing.`,
      );
    }
    const matches = matchSheetLearners(workspace, classId, sheet, resolution.rowAssignments ?? {});
    const unresolved = matches.filter((match) => match.status !== 'matched');
    if (unresolved.length > 0) {
      const preview = unresolved
        .slice(0, 8)
        .map((match) => `${match.workbookName} (${sheet.sheetName}, row ${match.rowNumber})`)
        .join(', ');
      throw new Error(
        `${unresolved.length} learner row(s) do not match the selected class roster: ${preview}${unresolved.length > 8 ? '…' : ''}. The marks importer does not create new learners automatically. Resolve each row before importing.`,
      );
    }
    const duplicates = duplicateMatchedRows(matches);
    if (duplicates.length > 0) {
      const first = duplicates[0]!;
      throw new Error(
        `Worksheet ${sheet.sheetName} lists ${first.learnerName} more than once (rows ${first.duplicateOfRow} and ${first.rowNumber}). Each learner may appear only once per subject.`,
      );
    }
    const matchByRow = new Map(matches.map((match) => [match.rowNumber, match]));
    for (const match of matches) {
      if (match.matchedLearnerId) importedLearnerIds.add(match.matchedLearnerId);
    }

    const existingSubject = options.reuseExistingSubjects
      ? subjectsByName.get(normalizeName(resolution.subjectName))
      : undefined;
    let subject: Subject;
    let components: AssessmentComponent[];
    if (existingSubject) {
      subject = existingSubject;
      const scheme = workspace.schemes.find((item) => item.id === existingSubject.schemeId);
      components = [...(scheme?.components ?? [])].sort((a, b) => a.order - b.order);
      const missing = sheet.components.find((parsed) => {
        const match = components.find((component) => {
          if (component.max !== parsed.max) return false;
          if (parsed.kind === 'exam') return component.kind === 'exam';
          return normalizeName(component.name) === normalizeName(parsed.name);
        });
        return !match;
      });
      if (missing) {
        throw new Error(
          `The workbook column "${missing.header}" does not match the assessment scheme for ${subject.name}. Update the scheme or the workbook before importing.`,
        );
      }
    } else {
      const schemeId = newId('scheme');
      components = sheet.components.map((component, index) => ({
        id: newId('component'),
        name: component.name,
        kind: component.kind,
        max: component.max,
        order: index + 1,
      }));
      const examComponent = sheet.components.find((c) => c.kind === 'exam');
      const scheme: AssessmentScheme = {
        id: schemeId,
        name: `${resolution.subjectName} scheme`,
        components,
        examScaleMax: examComponent ? examComponent.max / 2 : 50,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      workspace.schemes.push(scheme);
      subject = {
        id: newId('subject'),
        classId,
        name: resolution.subjectName,
        code: uniqueSubjectCode(workspace, classId, resolution.subjectName),
        schemeId,
        includeInOverall: true,
        assignedToMe: true,
        teacherLabel: '',
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      workspace.subjects.push(subject);
      subjectsByName.set(normalizeName(subject.name), subject);
    }

    for (const row of sheet.learners) {
      const match = matchByRow.get(row.rowNumber);
      if (!match?.matchedLearnerId) continue;
      const learnerId = match.matchedLearnerId;
      sheet.components.forEach((parsed) => {
        const mark = row.marks[parsed.columnIndex];
        if (!mark || mark.value === null) return;
        const component = components.find((item) => {
          if (item.max !== parsed.max) return false;
          if (parsed.kind === 'exam') return item.kind === 'exam';
          return normalizeName(item.name) === normalizeName(parsed.name);
        });
        if (!component) return;
        const entry: MarkEntry = {
          learnerId,
          subjectId: subject.id,
          componentId: component.id,
          value: mark.value,
          updatedAt: timestamp,
        };
        workspace.marks[markKey(subject.id, learnerId, component.id)] = entry;
        markCount += 1;
      });
    }
    if (options.onBehalfOf && !subject.teacherLabel) subject.teacherLabel = options.onBehalfOf;
    subject.updatedAt = timestamp;
  }

  if (options.teacherName) workspace.settings.teacherName = options.teacherName;
  if (options.schoolName) workspace.settings.schoolName = options.schoolName;
  workspace.revision += 1;
  workspace.updatedAt = timestamp;
  const attribution = options.onBehalfOf
    ? ` Uploaded by ${options.uploadedByName || 'the Class Teacher'} on behalf of ${options.onBehalfOf} (prepared by ${options.onBehalfOf}).`
    : options.uploadedByName
      ? ` Uploaded by ${options.uploadedByName}.`
      : '';
  workspace.audits.unshift({
    id: newId('audit'),
    at: timestamp,
    actor: options.uploadedByName || 'teacher',
    action: 'import.commit',
    entityType: 'class',
    entityId: classId,
    summary: `Imported ${included.length} worksheet(s) from ${analysis.fileName}: ${markCount} marks.${attribution}`,
  });

  return {
    workspace,
    summary: {
      learners: importedLearnerIds.size,
      subjects: included.length,
      marks: markCount,
      skippedSheets: resolutions.filter((r) => !r.include).map((r) => r.sheetName),
    },
  };
}

// Kept for callers that referenced the old helper; row order is never identity.
export function describeRosterMatch(rowName: string, matched: boolean): string {
  return matched
    ? `${rowName} matched an existing learner.`
    : `${rowName} does not match any learner in this class.`;
}
