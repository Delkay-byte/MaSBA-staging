import * as XLSX from 'xlsx';
import type { Workspace } from '../domain/types';
import { normalizeName } from '../domain/ids';
import { cleanCell, parseGenderCell } from './excelImport';
import {
  findAdmissionConflict,
  normalizeAdmissionNumber,
  planGeneratedAdmissionNumbers,
  validateAdmissionNumberFormat,
} from '../domain/admissionNumbers';

export interface ParsedRosterRow {
  rowNumber: number;
  fullName: string;
  gender: 'boy' | 'girl' | 'unspecified';
  genderRaw: string;
  admissionNumber?: string;
  issues: string[];
}

export interface ParsedRosterExcludedRow {
  rowNumber: number;
  label: string;
  reason: 'summary' | 'note';
}

export interface RosterParseResult {
  fileName: string;
  sheetName: string;
  rows: ParsedRosterRow[];
  excludedRows: ParsedRosterExcludedRow[];
  errors: string[];
  warnings: string[];
}

const NAME_HEADERS = new Set([
  'LEARNERNAME',
  'STUDENTNAME',
  'FULLNAME',
  'LEARNERFULLNAME',
  'PUPILNAME',
  'NAME',
]);
const ADMISSION_HEADERS = new Set([
  'ADMISSIONNO',
  'ADMISSIONNUMBER',
  'ADMISSIONNUM',
  'ADMISSIONNUMBERNO',
  'ADMNO',
  'ADMISSION',
]);
const GENDER_HEADERS = new Set(['GENDER', 'SEX', 'BOYGIRL', 'GIRLBOY']);

const ROSTER_NOTE_LABEL =
  /^(total|totals|subtotal|average|avg|mean|class\s+(average|total|summary)|summary|legend|class\s+list|notes?|remarks?|synthetic\s+qa\s+data|end\s+of)\b/i;

function headerKey(value: unknown): string {
  return cleanCell(value)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** Parses a student roster workbook (name, gender, optional admission number). */
export function parseRosterWorkbook(
  buffer: ArrayBuffer | Uint8Array,
  fileName = 'roster.xlsx',
): RosterParseResult {
  const result: RosterParseResult = {
    fileName,
    sheetName: '',
    rows: [],
    excludedRows: [],
    errors: [],
    warnings: [],
  };
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: 'array' });
  } catch {
    result.errors.push('Could not read that workbook. Use a valid .xlsx or .xls file.');
    return result;
  }

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: true,
      defval: null,
    });
    let headerIndex = -1;
    let nameCol = -1;
    let admissionCol = -1;
    let genderCol = -1;
    for (let index = 0; index < Math.min(rows.length, 40); index += 1) {
      const row = rows[index] ?? [];
      const keys = row.map(headerKey);
      const n = keys.findIndex((key) => NAME_HEADERS.has(key));
      const g = keys.findIndex((key) => GENDER_HEADERS.has(key));
      if (n !== -1 && g !== -1) {
        headerIndex = index;
        nameCol = n;
        genderCol = g;
        admissionCol = keys.findIndex((key) => ADMISSION_HEADERS.has(key));
        break;
      }
    }
    if (headerIndex === -1) continue;

    result.sheetName = sheetName;
    const parsed: ParsedRosterRow[] = [];
    for (let index = headerIndex + 1; index < rows.length; index += 1) {
      const row = rows[index] ?? [];
      const fullName = cleanCell(row[nameCol]).replace(/\s+/g, ' ');
      if (!fullName) continue;
      if (ROSTER_NOTE_LABEL.test(fullName)) {
        result.excludedRows.push({
          rowNumber: index + 1,
          label: fullName.length > 120 ? `${fullName.slice(0, 120)}…` : fullName,
          reason: /^(notes?|remarks?|synthetic\s+qa\s+data|legend)/i.test(fullName)
            ? 'note'
            : 'summary',
        });
        continue;
      }
      const issues: string[] = [];
      if (fullName.length > 160) issues.push('Learner name is too long (maximum 160 characters).');
      const genderRaw = cleanCell(row[genderCol]);
      const gender = parseGenderCell(row[genderCol]);
      if (gender === 'unspecified') issues.push('Choose Boy or Girl for this learner.');
      const admissionRaw = admissionCol === -1 ? '' : cleanCell(row[admissionCol]);
      let admissionNumber: string | undefined;
      if (admissionRaw) {
        const issue = validateAdmissionNumberFormat(admissionRaw);
        if (issue) issues.push(issue);
        else admissionNumber = admissionRaw.replace(/\s+/g, ' ').trim();
      }
      parsed.push({
        rowNumber: index + 1,
        fullName,
        gender,
        genderRaw,
        ...(admissionNumber ? { admissionNumber } : {}),
        issues,
      });
    }
    if (parsed.length === 0) {
      result.errors.push(`Sheet "${sheetName}" has a roster header but no learner rows.`);
      return result;
    }
    result.rows = parsed;
    return result;
  }

  result.errors.push(
    'No roster sheet was found. The workbook needs headers such as Learner Name, Gender and (optionally) Admission Number.',
  );
  return result;
}

export interface RosterPreviewRow {
  rowNumber: number;
  fullName: string;
  gender: 'boy' | 'girl' | 'unspecified';
  admissionNumber?: string;
  admissionSource: 'manual' | 'generated' | 'missing';
  issues: string[];
  valid: boolean;
  duplicateOfRow?: number;
}

export interface RosterImportPreview {
  rows: RosterPreviewRow[];
  error: string | null;
  excludedCount: number;
  readyCount: number;
  duplicateLearners: number;
  duplicateAdmissions: number;
  autoGenerated: number;
  provisional: boolean;
}

export function previewRosterImport(
  workspace: Workspace,
  classId: string,
  parsed: RosterParseResult,
  options: {
    autoGenerateAdmission: boolean;
    schoolName: string;
    date?: Date;
    provisional?: boolean;
  },
): RosterImportPreview {
  const errors: string[] = [];
  const existingClass = workspace.classes.some((cls) => cls.id === classId);
  if (!existingClass) errors.push('Choose an existing class before preparing the roster.');
  if (parsed.errors.length > 0) errors.push(...parsed.errors);

  const missingAdmission = parsed.rows.filter((row) => !row.admissionNumber).length;
  let generated: string[] = [];
  let provisional = false;
  if (options.autoGenerateAdmission && missingAdmission > 0) {
    // Reserve manual admission numbers present in this workbook too, so a
    // generated number can never collide with a manual one in the same upload.
    const manualNumbers = parsed.rows
      .map((row) => row.admissionNumber)
      .filter((value): value is string => Boolean(value));
    const generationWorkspace =
      manualNumbers.length > 0
        ? {
            ...workspace,
            learners: [
              ...workspace.learners,
              ...manualNumbers.map((admissionNumber, index) => ({
                id: `roster_preview_${index}`,
                classId,
                fullName: `Reserved admission ${index}`,
                normalizedName: `RESERVED ADMISSION ${index}`,
                masterId: `roster_preview_${index}`,
                admissionNumber,
                gender: 'unspecified' as const,
                status: 'active' as const,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              })),
            ],
          }
        : workspace;
    const plan = planGeneratedAdmissionNumbers(
      generationWorkspace,
      options.schoolName,
      missingAdmission,
      {
        date: options.date,
        provisional: options.provisional,
      },
    );
    if (!plan.ok) {
      errors.push(plan.error);
    } else {
      generated = plan.admissionNumbers;
      provisional = plan.provisional;
    }
  }

  const classLearners = workspace.learners.filter(
    (learner) => learner.classId === classId && learner.status === 'active',
  );
  const existingByName = new Map(
    classLearners.map((learner) => [normalizeName(learner.fullName), learner] as const),
  );
  const seenNames = new Map<string, number>();
  const seenAdmissions = new Map<string, number>();
  let generatedIndex = 0;
  let duplicateLearners = 0;
  let duplicateAdmissions = 0;
  let autoGenerated = 0;

  const rows: RosterPreviewRow[] = parsed.rows.map((row) => {
    const issues = [...row.issues];
    let admissionNumber = row.admissionNumber;
    let admissionSource: RosterPreviewRow['admissionSource'] = admissionNumber
      ? 'manual'
      : 'missing';
    if (!admissionNumber && options.autoGenerateAdmission) {
      if (generatedIndex < generated.length) {
        admissionNumber = generated[generatedIndex];
        generatedIndex += 1;
        admissionSource = 'generated';
        autoGenerated += 1;
      } else if (!errors.length) {
        issues.push('Admission number could not be generated.');
      }
    }
    if (!admissionNumber && !options.autoGenerateAdmission) {
      issues.push('Enter an admission number or choose automatic generation.');
    }
    let duplicateOfRow: number | undefined;
    const nameKey = normalizeName(row.fullName);
    const workbookNameRow = seenNames.get(nameKey);
    if (workbookNameRow !== undefined) {
      duplicateOfRow = workbookNameRow;
      duplicateLearners += 1;
      issues.push(`Duplicate learner in the workbook (same name as row ${workbookNameRow}).`);
    } else {
      seenNames.set(nameKey, row.rowNumber);
    }
    const existing = existingByName.get(nameKey);
    if (existing) {
      duplicateLearners += 1;
      issues.push(`A learner named ${existing.fullName} is already in this class.`);
    }
    if (admissionNumber) {
      const admissionKey = normalizeAdmissionNumber(admissionNumber);
      const workbookAdmissionRow = seenAdmissions.get(admissionKey);
      if (workbookAdmissionRow !== undefined) {
        duplicateOfRow = duplicateOfRow ?? workbookAdmissionRow;
        duplicateAdmissions += 1;
        issues.push(
          `Duplicate admission number in the workbook (same as row ${workbookAdmissionRow}).`,
        );
      } else {
        seenAdmissions.set(admissionKey, row.rowNumber);
        const conflict = findAdmissionConflict(workspace, admissionNumber);
        if (conflict) {
          duplicateAdmissions += 1;
          issues.push(
            `Admission number ${admissionNumber} is already used by ${conflict.fullName}.`,
          );
        }
      }
    }
    return {
      rowNumber: row.rowNumber,
      fullName: row.fullName,
      gender: row.gender,
      ...(admissionNumber ? { admissionNumber } : {}),
      admissionSource,
      issues,
      valid: issues.length === 0 && errors.length === 0,
      ...(duplicateOfRow !== undefined ? { duplicateOfRow } : {}),
    };
  });

  return {
    rows,
    error: errors.length ? errors[0]! : null,
    excludedCount: parsed.excludedRows.length,
    readyCount: rows.filter((row) => row.valid).length,
    duplicateLearners,
    duplicateAdmissions,
    autoGenerated,
    provisional,
  };
}
