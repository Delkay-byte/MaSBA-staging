/**
 * Dedicated learner roster import. Parsing is local and side-effect free.
 * Known title/meta rows are skipped by finding the real header row. Roster
 * import never changes SBA marks and SBA import never creates learners.
 */
import * as XLSX from 'xlsx';
import type { Workspace } from '../domain/types';
import { normalizeName } from '../domain/ids';
import {
  cleanAdmissionNumber,
  findAdmissionConflict,
  normalizeAdmissionNumber,
  validateAdmissionNumberFormat,
} from '../domain/admissionNumbers';

const MAX_ROWS = 5000;

export interface RosterSheet {
  name: string;
  headers: string[];
  rows: Record<string, unknown>[];
  rowNumbers: number[];
  titleRows: number;
}

export interface RosterMapping {
  nameColumn: string;
  admissionColumn: string | null;
  genderColumn: string | null;
}

export interface RosterPreviewRow {
  rowNumber: number;
  fullName: string;
  admissionNumber: string;
  gender: 'boy' | 'girl' | 'unspecified';
  status: 'ready' | 'existing' | 'duplicate' | 'invalid';
  errors: string[];
}

function clean(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim();
}

const NAME_HEADERS = ['learner name', 'student name', 'full name', 'name', 'pupil'];
const ADMISSION_HEADERS = ['admission number', 'admission no', 'admission', 'roll number', 'roll'];
const GENDER_HEADERS = ['gender', 'sex'];

function headerKey(value: unknown): string {
  return clean(value).toLowerCase().replace(/\s+/g, ' ');
}

export function parseRosterWorkbook(buffer: ArrayBuffer): RosterSheet[] {
  const workbook = XLSX.read(buffer, { type: 'array', cellFormula: false, cellHTML: false });
  const sheets: RosterSheet[] = [];
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: null,
      raw: true,
      blankrows: true,
    });
    if (matrix.length === 0) continue;
    let headerIndex = -1;
    for (let index = 0; index < Math.min(matrix.length, 30); index += 1) {
      const cells = (matrix[index] ?? []).map(headerKey);
      const hasName = cells.some((cell) => NAME_HEADERS.includes(cell));
      if (hasName) {
        headerIndex = index;
        break;
      }
    }
    if (headerIndex < 0) continue;
    const headerRow = (matrix[headerIndex] ?? []).map((cell) => clean(cell));
    const headers = headerRow.map((header, index) => header || `Column ${index + 1}`);
    const rows: Record<string, unknown>[] = [];
    const rowNumbers: number[] = [];
    for (let index = headerIndex + 1; index < matrix.length; index += 1) {
      const cells = matrix[index] ?? [];
      if (cells.every((cell) => clean(cell) === '')) continue;
      const row: Record<string, unknown> = {};
      headers.forEach((header, column) => {
        row[header] = cells[column] ?? null;
      });
      rows.push(row);
      rowNumbers.push(index + 1);
      if (rows.length >= MAX_ROWS) break;
    }
    sheets.push({
      name,
      headers,
      rows,
      rowNumbers,
      titleRows: headerIndex,
    });
  }
  return sheets;
}

export function suggestRosterMapping(sheet: RosterSheet): RosterMapping {
  const find = (hints: string[]): string | null => {
    for (const hint of hints) {
      const exact = sheet.headers.find((header) => headerKey(header) === hint);
      if (exact) return exact;
    }
    return (
      sheet.headers.find((header) => hints.some((hint) => headerKey(header).includes(hint))) ?? null
    );
  };
  const nameColumn = find(NAME_HEADERS);
  if (!nameColumn) throw new Error('No learner name column was found in the roster workbook.');
  return {
    nameColumn,
    admissionColumn: find(ADMISSION_HEADERS),
    genderColumn: find(GENDER_HEADERS),
  };
}

function parseGender(raw: unknown): 'boy' | 'girl' | 'unspecified' {
  const value = clean(raw).toLowerCase();
  if (value === 'boy' || value === 'male' || value === 'm') return 'boy';
  if (value === 'girl' || value === 'female' || value === 'f') return 'girl';
  return 'unspecified';
}

function admissionKey(value: string): string {
  return normalizeAdmissionNumber(value);
}

export interface RosterImportPreview {
  rows: RosterPreviewRow[];
  summary: { ready: number; existing: number; duplicate: number; invalid: number };
}

export function buildRosterImport(args: {
  workspace: Workspace;
  classId: string;
  sheet: RosterSheet;
  mapping: RosterMapping;
}): RosterImportPreview {
  const { workspace, classId, sheet, mapping } = args;
  const existing = workspace.learners.filter((learner) => learner.classId === classId);
  const classAdmissions = new Set(
    existing
      .filter((learner) => learner.admissionNumber)
      .map((learner) => admissionKey(learner.admissionNumber!)),
  );
  const existingNames = new Map(
    existing.map((learner) => [normalizeName(learner.fullName), learner]),
  );
  const seenAdmissions = new Set<string>();
  const seenNames = new Map<string, number>();
  const rows: RosterPreviewRow[] = [];
  const summary = { ready: 0, existing: 0, duplicate: 0, invalid: 0 };

  sheet.rows.forEach((row, index) => {
    const rowNumber = sheet.rowNumbers[index] ?? index + 2;
    const fullName = clean(row[mapping.nameColumn]).replace(/\s+/g, ' ');
    const rawAdmission = mapping.admissionColumn ? clean(row[mapping.admissionColumn]) : '';
    const admissionNumber = rawAdmission ? cleanAdmissionNumber(rawAdmission) : '';
    const gender = mapping.genderColumn ? parseGender(row[mapping.genderColumn]) : 'unspecified';
    const errors: string[] = [];
    let status: RosterPreviewRow['status'] = 'ready';
    if (!fullName) {
      status = 'invalid';
      errors.push('A learner name is required.');
    }
    if (admissionNumber) {
      const admissionIssue = validateAdmissionNumberFormat(admissionNumber);
      if (admissionIssue) {
        status = 'invalid';
        errors.push(admissionIssue);
      }
    }
    if (gender === 'unspecified') {
      status = 'invalid';
      errors.push('Gender must be Boy or Girl.');
    }
    const nameKey = normalizeName(fullName);
    const admKey = admissionNumber ? admissionKey(admissionNumber) : '';
    if (status !== 'invalid' && fullName) {
      // A duplicate inside the workbook takes precedence over matching an
      // existing class record, because only the first occurrence can be new.
      if (admKey && seenAdmissions.has(admKey)) {
        status = 'duplicate';
        errors.push('Duplicate admission number in this workbook.');
      } else if (seenNames.has(nameKey)) {
        status = 'duplicate';
        errors.push('Duplicate learner name in this workbook.');
      } else if (admKey && classAdmissions.has(admKey)) {
        status = 'existing';
        errors.push('A learner with this admission number already exists in this class.');
      } else if (existingNames.has(nameKey)) {
        status = 'existing';
        errors.push('A learner with this exact name already exists in this class.');
      } else if (admKey) {
        const conflict = findAdmissionConflict(workspace, admissionNumber, { classId });
        if (conflict) {
          status = 'duplicate';
          errors.push(
            `Admission number ${admissionNumber} is already used by ${conflict.fullName}.`,
          );
        }
      }
      // Record every valid row that was seen, including rows that already
      // exist in the class, so a later duplicate cannot pass as new.
      if (admKey) seenAdmissions.add(admKey);
      seenNames.set(nameKey, rowNumber);
    }
    summary[status] += 1;
    rows.push({
      rowNumber,
      fullName,
      admissionNumber,
      gender,
      status,
      errors,
    });
  });
  return { rows, summary };
}
