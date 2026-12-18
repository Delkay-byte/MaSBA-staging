import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  commitImport,
  correctParsedMark,
  correctParsedMarkText,
  parseWorkbook,
  previewSheetImport,
} from './excelImport';
import type { SheetResolution } from './excelImport';
import { makeWorkspace, makeLearner } from '../test/factories';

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

function subjectSheet(
  subject: string,
  learners: (string | number | null)[][],
  options: { footer?: string } = {},
): XLSX.WorkSheet {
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
    [options.footer ?? 'Legend: yellow cells = type here.'],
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

function rosterWorkspace() {
  const workspace = makeWorkspace({ learnerNames: [] });
  const names = ['ALPHA ONE', 'BETA TWO', 'GAMMA THREE'];
  names.forEach((name, index) => {
    workspace.learners.push({
      ...makeLearner(`learner_${index + 1}`, name),
      admissionNumber: `KCS-20261217-000${index + 1}`,
    });
  });
  return workspace;
}

function correctedAnalysis() {
  const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
  const science = analysis.sheets.find((s) => s.sheetName === 'SCIENCE')!;
  const beta = science.learners.find((l) => l.name === 'BETA TWO')!;
  return correctParsedMark(
    analysis,
    'SCIENCE',
    beta.rowNumber,
    science.components[0].columnIndex,
    20,
  );
}

function resolutions(
  analysis: ReturnType<typeof parseWorkbook>,
  assignGammaThreer = false,
): SheetResolution[] {
  return analysis.sheets
    .filter((sheet) => !sheet.duplicateOf)
    .map((sheet) => ({
      sheetName: sheet.sheetName,
      include: true,
      subjectName: sheet.subjectName,
      nameAssignments: {},
      rowAssignments:
        assignGammaThreer && sheet.sheetName === 'SCIENCE'
          ? Object.fromEntries(
              sheet.learners
                .filter((learner) => learner.name === 'GAMMA THREEE')
                .map((learner) => [learner.rowNumber, 'learner_3']),
            )
          : {},
    }));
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

  it('excludes footer/summary rows instead of treating them as an eleventh learner', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const english = analysis.sheets.find((s) => s.sheetName === 'ENGLISH')!;
    expect(english.learners).toHaveLength(3);
    expect(english.excludedRows).toHaveLength(1);
    expect(english.excludedRows[0]!.reason).toBe('note');
    expect(english.excludedRows[0]!.label).toMatch(/Legend/i);
  });

  it('excludes synthetic QA footer notes and TOTAL summary rows safely', () => {
    const wb = XLSX.utils.book_new();
    const sheet = subjectSheet(
      'HISTORY',
      [
        ['ALPHA ONE', 10, 5, 5, 5, null, 50, null, null, null],
        ['TOTAL', null, null, null, null, null, null, null, null, null],
        ['CLASS AVERAGE', null, null, null, null, null, null, null, null, null],
      ],
      {
        footer: 'SYNTHETIC QA DATA — these learners and marks are not real school records.',
      },
    );
    XLSX.utils.book_append_sheet(wb, sheet, 'History ');
    const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const analysis = parseWorkbook(buffer, 'footer.xlsx');
    const parsed = analysis.sheets[0]!;
    expect(parsed.learners.map((row) => row.name)).toEqual(['ALPHA ONE']);
    expect(parsed.excludedRows.map((row) => row.reason)).toEqual(['summary', 'summary', 'note']);
  });

  it('accepts two-decimal values that become binary floating point (12.3, 12.30)', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      subjectSheet('ENGLISH LANGUAGE', [
        ['ALPHA ONE', 12.3, 5.5, 5, 5, null, 50.25, null, null, null],
        ['BETA TWO', 12.3, 5.5, 5, 5, null, 50.25, null, null, null],
      ]),
      'ENGLISH',
    );
    const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const analysis = parseWorkbook(buffer, 'decimals.xlsx');
    const sheet = analysis.sheets[0]!;
    expect(sheet.learners.every((row) => row.issues.length === 0)).toBe(true);
    expect(sheet.learners[0]!.marks[sheet.components[0].columnIndex]!.value).toBe(12.3);
    expect(sheet.learners[0]!.marks[sheet.components[1].columnIndex]!.value).toBe(5.5);
    expect(sheet.learners[0]!.marks[sheet.components[4].columnIndex]!.value).toBe(50.25);
  });

  it('accepts blank marks and explicit zero without confusing them', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      subjectSheet('ENGLISH LANGUAGE', [['ALPHA ONE', 0, null, 5, 5, null, 50, null, null, null]]),
      'ENGLISH',
    );
    const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const analysis = parseWorkbook(buffer, 'zero.xlsx');
    const sheet = analysis.sheets[0]!;
    const row = sheet.learners[0]!;
    expect(row.issues).toHaveLength(0);
    expect(row.marks[sheet.components[0].columnIndex]!.value).toBe(0);
    expect(row.marks[sheet.components[1].columnIndex]!.value).toBeNull();
  });

  it('rejects 12.345 and 12.3450001 while allowing correction before commit', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      subjectSheet('ENGLISH LANGUAGE', [
        ['ALPHA ONE', 12.345, 5, 5, 5, null, 50, null, null, null],
        ['BETA TWO', 12.3450001, 5, 5, 5, null, 50, null, null, null],
      ]),
      'ENGLISH',
    );
    const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const analysis = parseWorkbook(buffer, 'decimal.xlsx');
    const sheet = analysis.sheets.find((s) => s.sheetName === 'ENGLISH')!;
    for (const learner of sheet.learners) {
      expect(learner.issues.join(' ')).toMatch(/2 decimal places/);
    }
    const learner = sheet.learners[0]!;
    const column = sheet.components[0].columnIndex;
    const corrected = correctParsedMark(
      analysis,
      sheet.sheetName,
      learner.rowNumber,
      column,
      12.34,
    );
    const correctedSheet = corrected.sheets.find((s) => s.sheetName === 'ENGLISH')!;
    const correctedRow = correctedSheet.learners[0]!;
    expect(correctedRow.issues.join(' ')).not.toMatch(/2 decimal places/);
    const base = rosterWorkspace();
    base.learners = base.learners.filter((item) => item.id !== 'learner_2');
    const resolutions: SheetResolution[] = [
      {
        sheetName: correctedSheet.sheetName,
        include: true,
        subjectName: correctedSheet.subjectName,
        nameAssignments: {},
        rowAssignments: { [correctedRow.rowNumber]: 'learner_1' },
      },
    ];
    // The second uncorrected row is still invalid, so commit must refuse it.
    expect(() => commitImport(base, corrected, resolutions)).toThrow(/invalid marks/i);
  });

  it('lets the teacher correct an invalid mark textually before committing', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const science = analysis.sheets.find((s) => s.sheetName === 'SCIENCE')!;
    const beta = science.learners.find((l) => l.name === 'BETA TWO')!;
    const column = science.components[0].columnIndex;
    const corrected = correctParsedMarkText(analysis, 'SCIENCE', beta.rowNumber, column, '20');
    const correctedBeta = corrected.sheets
      .find((s) => s.sheetName === 'SCIENCE')!
      .learners.find((l) => l.name === 'BETA TWO')!;
    expect(correctedBeta.issues).toHaveLength(0);
    expect(correctedBeta.marks[column].value).toBe(20);
  });
});

describe('Excel import matching and preview', () => {
  it('matches by canonical learner ID first, then admission number, then exact name', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const base = rosterWorkspace();
    base.learners[0]!.fullName = 'Renamed Learner';
    base.learners[0]!.normalizedName = 'RENAMED LEARNER';
    // Admission number column not present in this legacy workbook; name matches ALPHA ONE? no.
    const sheet = {
      ...analysis.sheets[0]!,
      learners: analysis.sheets[0]!.learners.map((row) =>
        row.name === 'ALPHA ONE'
          ? { ...row, admissionNumber: 'KCS-20261217-0001', learnerId: undefined }
          : row,
      ),
    };
    const preview = previewSheetImport(base, 'class_1', sheet, sheet.subjectName);
    const alpha = preview.matches.find((match) => match.workbookName === 'ALPHA ONE')!;
    expect(alpha.status).toBe('matched');
    expect(alpha.method).toBe('admission');
    expect(alpha.matchedLearnerId).toBe('learner_1');

    const idSheet = {
      ...sheet,
      learners: sheet.learners.map((row) =>
        row.name === 'ALPHA ONE' ? { ...row, learnerId: 'learner_1' } : row,
      ),
    };
    const idPreview = previewSheetImport(base, 'class_1', idSheet, sheet.subjectName);
    expect(idPreview.matches.find((match) => match.workbookName === 'ALPHA ONE')!.method).toBe(
      'id',
    );
    const namePreview = previewSheetImport(base, 'class_1', sheet, sheet.subjectName);
    expect(namePreview.matches.find((match) => match.workbookName === 'BETA TWO')!.method).toBe(
      'name',
    );
  });

  it('flags ambiguous duplicate names for manual confirmation and never uses row position', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const base = rosterWorkspace();
    const duplicate = makeLearner('learner_9', 'BETA TWO');
    base.learners.push(duplicate);
    const preview = previewSheetImport(
      base,
      'class_1',
      analysis.sheets[0]!,
      analysis.sheets[0]!.subjectName,
    );
    const beta = preview.matches.find((match) => match.workbookName === 'BETA TWO')!;
    expect(beta.status).toBe('ambiguous');
    expect(beta.candidates.map((candidate) => candidate.id).sort()).toEqual([
      'learner_2',
      'learner_9',
    ]);
    const resolved = previewSheetImport(
      base,
      'class_1',
      analysis.sheets[0]!,
      analysis.sheets[0]!.subjectName,
      { [beta.rowNumber]: 'learner_9' },
    );
    expect(
      resolved.matches.find((match) => match.workbookName === 'BETA TWO')!.matchedLearnerId,
    ).toBe('learner_9');
  });

  it('flags duplicate matched rows in a sheet', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const base = rosterWorkspace();
    const sheet = analysis.sheets[0]!;
    const duplicateSheet = {
      ...sheet,
      learners: [...sheet.learners, { ...sheet.learners[0]!, rowNumber: 99 }],
    };
    const preview = previewSheetImport(base, 'class_1', duplicateSheet, sheet.subjectName);
    expect(preview.duplicateRows).toHaveLength(1);
  });

  it('never matches the footer note as a learner', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const base = rosterWorkspace();
    const preview = previewSheetImport(
      base,
      'class_1',
      analysis.sheets[0]!,
      analysis.sheets[0]!.subjectName,
    );
    expect(preview.matches.map((match) => match.workbookName)).toEqual([
      'ALPHA ONE',
      'BETA TWO',
      'GAMMA THREE',
    ]);
    expect(preview.matches.every((match) => match.status === 'matched')).toBe(true);
  });
});

describe('Excel import commit', () => {
  it('commits confirmed worksheets with stable learner ids and marks', () => {
    const analysis = correctedAnalysis();
    const base = rosterWorkspace();
    const result = commitImport(base, analysis, resolutions(analysis, true));
    expect(result.summary.subjects).toBe(2);
    expect(result.summary.learners).toBe(3);
    expect(result.summary.marks).toBe(30);
    expect(result.workspace.subjects.map((s) => s.name).sort()).toEqual([
      'ENGLISH LANGUAGE',
      'English Language',
      'SCIENCE',
    ]);
    const ids = new Set(result.workspace.learners.map((l) => l.id));
    expect(ids.size).toBe(3);
    for (const mark of Object.values(result.workspace.marks)) {
      expect(ids.has(mark.learnerId)).toBe(true);
    }
    // Blank cells stay absent, so a blank mark is never converted to zero.
    expect(Object.values(result.workspace.marks).some((mark) => mark.value === null)).toBe(false);
  });

  it('requires manual confirmation before mapping a differently spelled row', () => {
    const analysis = correctedAnalysis();
    const base = rosterWorkspace();
    expect(() => commitImport(base, analysis, resolutions(analysis, false))).toThrow(
      /does not create new learners/i,
    );
  });

  it('maps a confirmed spelling variant to one existing learner', () => {
    const analysis = correctedAnalysis();
    const base = rosterWorkspace();
    const result = commitImport(base, analysis, resolutions(analysis, true));
    expect(result.summary.learners).toBe(3);
    const gamma = result.workspace.learners.filter((l) => l.normalizedName === 'GAMMA THREE');
    expect(gamma).toHaveLength(1);
    expect(result.workspace.learners.some((l) => l.normalizedName === 'GAMMA THREEE')).toBe(false);
  });

  it('rejects duplicate learner rows within one worksheet', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const base = rosterWorkspace();
    const english = analysis.sheets.find((sheet) => sheet.sheetName === 'ENGLISH')!;
    const duplicated = {
      ...analysis,
      sheets: analysis.sheets.map((sheet) =>
        sheet.sheetName === 'ENGLISH'
          ? {
              ...sheet,
              learners: [...sheet.learners, { ...sheet.learners[0]!, rowNumber: 50 }],
            }
          : sheet,
      ),
    };
    const resolution: SheetResolution[] = [
      {
        sheetName: 'ENGLISH',
        include: true,
        subjectName: english.subjectName,
        nameAssignments: {},
      },
    ];
    expect(() => commitImport(base, duplicated, resolution)).toThrow(/more than once/i);
  });

  it('requires an existing class and never creates learners from a marks workbook', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const base = makeWorkspace({ learnerNames: [] });
    expect(() => commitImport(base, analysis, resolutions(analysis, false))).toThrow(
      /does not create new learners|existing class|does not create classes/i,
    );
    const withRoster = rosterWorkspace();
    const before = withRoster.learners.length;
    const validAnalysis = correctedAnalysis();
    expect(() =>
      commitImport(withRoster, validAnalysis, resolutions(validAnalysis, false)),
    ).toThrow(/does not create new learners/i);
    expect(withRoster.learners).toHaveLength(before);
  });

  it('requires at least one included worksheet', () => {
    const analysis = parseWorkbook(workbookBuffer(), 'test.xlsx');
    const base = rosterWorkspace();
    expect(() =>
      commitImport(
        base,
        analysis,
        resolutions(analysis, false).map((r) => ({ ...r, include: false })),
      ),
    ).toThrow(/at least one/i);
  });
});
