import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { commitImport, correctParsedMark, parseWorkbook } from './excelImport';
import type { SheetResolution } from './excelImport';
import { makeWorkspace } from '../test/factories';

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

function subjectSheet(subject: string, learners: (string | number | null)[][]): XLSX.WorkSheet {
  const rows: (string | number | null)[][] = [
    [`KPOGEDE COMMUNITY SCHOOL - ${subject}`],
    [],
    ['Subject', subject],
    ['Class', 'ONE'],
    ['Number of Rows', learners.length],
    ['Term', 'FIRST TERM'],
    ['Teacher Name', 'MISS TEST'],
    [],
    HEADERS,
    ...learners,
    ['Legend: yellow cells = type here.'],
  ];
  return XLSX.utils.aoa_to_sheet(rows);
}

function workbookBuffer(): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const english = [
    ['ALPHA ONE', 10, 5, 5, 5, null, 50, null, null, null],
    ['BETA TWO', 20, 10, 10, 10, null, 100, null, null, null],
    ['GAMMA THREE', 0, 5, 5, 5, null, 0, null, null, null],
  ];
  XLSX.utils.book_append_sheet(wb, subjectSheet('ENGLISH LANGUAGE', english), 'ENGLISH');
  XLSX.utils.book_append_sheet(wb, subjectSheet('ENGLISH LANGUAGE', english), 'Sheet1');
  XLSX.utils.book_append_sheet(
    wb,
    subjectSheet('SCIENCE', [
      ['ALPHA ONE', 10, 5, 5, 5, null, 50, null, null, null],
      ['BETA TWO', 25, 10, 10, 10, null, 100, null, null, null],
      ['GAMMA THREEE', 10, 5, 5, 5, null, 40, null, null, null],
    ]),
    'SCIENCE',
  );
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

describe('Excel import analysis', () => {
  it('detects subject sheets, components and learners', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    expect(analysis.sheets).toHaveLength(3);
    const english = analysis.sheets.find((s) => s.sheetName === 'ENGLISH')!;
    expect(english.subjectName).toBe('ENGLISH LANGUAGE');
    expect(english.className).toBe('ONE');
    expect(english.termName).toBe('FIRST TERM');
    expect(english.teacherName).toBe('MISS TEST');
    expect(english.components.map((c) => c.kind)).toEqual(['ca', 'ca', 'ca', 'ca', 'exam']);
    expect(english.components.map((c) => c.max)).toEqual([20, 10, 10, 10, 100]);
    expect(english.learners).toHaveLength(3);
  });

  it('detects duplicate worksheets without discarding them', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const duplicate = analysis.sheets.find((s) => s.sheetName === 'Sheet1')!;
    expect(duplicate.duplicateOf).toBe('ENGLISH');
    expect(analysis.sheets).toHaveLength(3);
    expect(analysis.warnings.join(' ')).toMatch(/duplicates/i);
  });

  it('flags a possible spelling discrepancy but never merges automatically', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const issue = analysis.rosterIssues.find((i) => i.kind === 'possible-spelling');
    expect(issue).toBeDefined();
    expect(issue!.names.join(' ')).toMatch(/GAMMA THREEE/);
    expect(analysis.masterNames).toContain('GAMMA THREE');
    expect(analysis.masterNames).toContain('GAMMA THREEE');
  });

  it('flags marks outside the component maximum', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const science = analysis.sheets.find((s) => s.sheetName === 'SCIENCE')!;
    const beta = science.learners.find((l) => l.name === 'BETA TWO')!;
    expect(beta.issues.join(' ')).toMatch(/outside 0/);
  });

  it('flags more than two decimal places and allows correction before commit', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      subjectSheet('ENGLISH LANGUAGE', [
        ['ALPHA ONE', 12.345, 5, 5, 5, null, 50, null, null, null],
      ]),
      'ENGLISH',
    );
    const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const analysis = parseWorkbook(buffer, 'decimal.xlsx');
    const sheet = analysis.sheets.find((s) => s.sheetName === 'ENGLISH')!;
    const learner = sheet.learners[0]!;
    const column = sheet.components[0].columnIndex;
    expect(learner.issues.join(' ')).toMatch(/2 decimal places/);
    expect(learner.marks[column]?.value).toBeNull();

    const corrected = correctParsedMark(
      analysis,
      sheet.sheetName,
      learner.rowNumber,
      column,
      12.34,
    );
    const correctedSheet = corrected.sheets.find((s) => s.sheetName === 'ENGLISH')!;
    expect(correctedSheet.learners[0]!.issues.join(' ')).not.toMatch(/2 decimal places/);
    const base = makeWorkspace({ learnerNames: [] });
    const resolutions: SheetResolution[] = [
      {
        sheetName: correctedSheet.sheetName,
        include: true,
        subjectName: correctedSheet.subjectName,
        nameAssignments: Object.fromEntries(
          correctedSheet.learners.map((row) => [row.name, row.name]),
        ),
      },
    ];
    const result = commitImport(base, corrected, resolutions);
    expect(Object.values(result.workspace.marks).some((mark) => mark.value === 12.34)).toBe(true);
  });

  it('lets the teacher correct an invalid mark before committing', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const science = analysis.sheets.find((s) => s.sheetName === 'SCIENCE')!;
    const beta = science.learners.find((l) => l.name === 'BETA TWO')!;
    const column = science.components[0].columnIndex;
    const corrected = correctParsedMark(analysis, 'SCIENCE', beta.rowNumber, column, 20);
    const correctedBeta = corrected.sheets
      .find((s) => s.sheetName === 'SCIENCE')!
      .learners.find((l) => l.name === 'BETA TWO')!;
    expect(correctedBeta.issues).toHaveLength(0);
    expect(correctedBeta.marks[column].value).toBe(20);
  });
});

describe('Excel import commit', () => {
  function resolutions(
    analysis: ReturnType<typeof parseWorkbook>,
    mergeGamma: boolean,
  ): SheetResolution[] {
    return analysis.sheets
      .filter((sheet) => !sheet.duplicateOf)
      .map((sheet) => ({
        sheetName: sheet.sheetName,
        include: true,
        subjectName: sheet.subjectName,
        nameAssignments: Object.fromEntries(
          sheet.learners.map((learner) => [
            learner.name,
            mergeGamma && learner.name === 'GAMMA THREEE' ? 'GAMMA THREE' : learner.name,
          ]),
        ),
      }));
  }

  it('commits confirmed worksheets with stable learner ids and marks', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const base = makeWorkspace({ learnerNames: [] });
    const result = commitImport(base, analysis, resolutions(analysis, false));
    expect(result.summary.subjects).toBe(2);
    expect(result.summary.learners).toBe(4);
    expect(result.summary.marks).toBeGreaterThan(0);
    expect(result.workspace.subjects.map((s) => s.name).sort()).toEqual([
      'ENGLISH LANGUAGE',
      'English Language',
      'SCIENCE',
    ]);
    const ids = new Set(result.workspace.learners.map((l) => l.id));
    expect(ids.size).toBe(4);
    for (const mark of Object.values(result.workspace.marks)) {
      expect(ids.has(mark.learnerId)).toBe(true);
    }
  });

  it('maps a confirmed spelling variant to one master learner', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const base = makeWorkspace({ learnerNames: [] });
    const result = commitImport(base, analysis, resolutions(analysis, true));
    expect(result.summary.learners).toBe(3);
    const gamma = result.workspace.learners.filter((l) => l.normalizedName === 'GAMMA THREE');
    expect(gamma).toHaveLength(1);
  });

  it('requires at least one included worksheet', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const base = makeWorkspace({ learnerNames: [] });
    expect(() =>
      commitImport(
        base,
        analysis,
        resolutions(analysis, false).map((r) => ({ ...r, include: false })),
      ),
    ).toThrow(/at least one/i);
  });
});
