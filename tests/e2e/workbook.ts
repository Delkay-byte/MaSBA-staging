import * as XLSX from 'xlsx';
import fs from 'node:fs';
import path from 'node:path';

const HEADERS = [
  'Student Name',
  'Test 1\n(/20)',
  'Group Work\n(/10)',
  'Test 2\n(/10)',
  'Project Work\n(/10)',
  'Continuous\nAssessment (A)\n(/50)',
  'Terminal Exam\nRaw Mark\n(/100)',
  'Terminal Exam (B)\nScaled\n(/50)',
  'Total\n(A + B)\n(100%)',
  'Position',
];

export const SYNTHETIC_LEARNERS = [
  'AMA MENSAH',
  'KOFI BOATENG',
  'EFUA ASANTE',
  'YAW OWUSU',
  'ADWOA BAAH',
  'KWAME NKRUMAH',
];

export function largeSyntheticNames(count = 40): string[] {
  return Array.from(
    { length: count },
    (_, index) =>
      `SYNTHETIC ${['ABOAGYE', 'MENSAH', 'OWUSU', 'ASANTE'][index % 4]} ${['KWABENA', 'ADWOA', 'KOFI', 'EFUA'][index % 4]} LONG-NAME-${index + 1}`,
  );
}

/** Creates a standalone student roster workbook (not a marks workbook). */
export function createSyntheticRosterWorkbook(
  names: string[] = SYNTHETIC_LEARNERS,
  options: { admissions?: boolean } = {},
): string {
  const directory = path.join(process.cwd(), 'test-results', 'fixtures');
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'synthetic-roster.xlsx');
  const rows = [
    ['Synthetic Student Roster'],
    [],
    ['Learner Name', 'Gender', 'Admission Number'],
    ...names.map((name, index) => [
      name,
      index % 2 === 0 ? 'Boy' : 'Girl',
      options.admissions === false ? '' : `SYN-2026-${String(index + 1).padStart(3, '0')}`,
    ]),
  ];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [{ wch: 30 }, { wch: 10 }, { wch: 18 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Roster');
  const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  fs.writeFileSync(file, bytes);
  return file;
}

function subjectSheet(subject: string, rows: (string | number | null)[][]): XLSX.WorkSheet {
  return XLSX.utils.aoa_to_sheet([
    [`SYNTHETIC SCHOOL - ${subject}`],
    [],
    ['Subject', subject],
    ['Class', 'ONE'],
    ['Number of Rows', rows.length],
    ['Term', 'FIRST TERM'],
    ['Teacher Name', 'TEST TEACHER'],
    [],
    HEADERS,
    ...rows,
    ['Legend: synthetic QA data only.'],
  ]);
}

/**
 * Large synthetic class with long names, for print-layout checks.
 * Names are invented; no real learner data is used.
 */
export function createLargeSyntheticWorkbook(count = 40): string {
  const directory = path.join(process.cwd(), 'test-results', 'fixtures');
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'synthetic-large-class.xlsx');
  const names = largeSyntheticNames(count);
  const workbook = XLSX.utils.book_new();
  const rows = (offset: number) =>
    names.map((name, index) => [
      name,
      ((index + offset) % 20) + 0.5,
      (index % 10) + 0.25,
      (index % 9) + 0.5,
      (index % 8) + 0.75,
      null,
      Math.min(100, 30 + index * 1.5),
      null,
      null,
      null,
    ]);
  XLSX.utils.book_append_sheet(workbook, subjectSheet('ENGLISH LANGUAGE', rows(1)), 'ENGLISH');
  XLSX.utils.book_append_sheet(workbook, subjectSheet('MATHEMATICS', rows(3)), 'MATHS');
  const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  fs.writeFileSync(file, bytes);
  return file;
}

/** Creates a workbook with no real learner data, for automated tests only. */
export function createSyntheticWorkbook(): string {
  const directory = path.join(process.cwd(), 'test-results', 'fixtures');
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'synthetic-class.xlsx');
  const workbook = XLSX.utils.book_new();
  const english = SYNTHETIC_LEARNERS.map((name, index) => [
    name,
    10 + index,
    5 + (index % 5),
    5 + (index % 4),
    5 + (index % 3),
    null,
    40 + index * 10,
    null,
    null,
    null,
  ]);
  const maths = SYNTHETIC_LEARNERS.map((name, index) => [
    name,
    8 + index,
    4 + (index % 5),
    4 + (index % 4),
    4 + (index % 3),
    null,
    30 + index * 10,
    null,
    null,
    null,
  ]);
  XLSX.utils.book_append_sheet(workbook, subjectSheet('ENGLISH LANGUAGE', english), 'ENGLISH');
  XLSX.utils.book_append_sheet(workbook, subjectSheet('MATHEMATICS', maths), 'MATHS');
  const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  fs.writeFileSync(file, bytes);
  return file;
}
