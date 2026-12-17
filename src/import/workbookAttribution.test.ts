import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { commitImport, parseWorkbook, type SheetResolution } from './excelImport';
import { makeWorkspace } from '../test/factories';

function workbook(learnerName = 'ALPHA ONE') {
  const rows = [
    ['Subject', 'English Language'],
    ['Class', 'Basic 5'],
    ['Term', 'Term 1'],
    ['Teacher Name', 'Synthetic Subject Teacher B'],
    [],
    ['Student Name', 'Gender', 'Test 1 (/20)', 'Group Work (/10)', 'Terminal Exam Raw Mark (/100)'],
    [learnerName, 'Boy', 15, 8, 72],
  ];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'English Language');
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

function resolutionFor(
  analysis: ReturnType<typeof parseWorkbook>,
  subjectName?: string,
): SheetResolution[] {
  return analysis.sheets.map((sheet) => ({
    sheetName: sheet.sheetName,
    include: true,
    subjectName: subjectName ?? sheet.subjectName,
    nameAssignments: Object.fromEntries(sheet.learners.map((row) => [row.name, row.name])),
  }));
}

describe('synthetic workbook attribution and roster safety', () => {
  it('reuses the configured subject and records the actual uploader and on-behalf teacher', () => {
    const analysis = parseWorkbook(workbook(), '03_Subject_Teacher_B.xlsx');
    const base = makeWorkspace({ learnerNames: ['ALPHA ONE'] });
    const result = commitImport(base, analysis, resolutionFor(analysis), {
      classId: 'class_1',
      requireExistingRoster: true,
      reuseExistingSubjects: true,
      uploadedByName: 'class.teacher@example.invalid',
      onBehalfOf: 'Synthetic Subject Teacher B',
    });
    expect(result.workspace.subjects).toHaveLength(1);
    expect(result.summary.subjects).toBe(1);
    expect(Object.keys(result.workspace.marks).length).toBeGreaterThan(0);
    expect(result.workspace.audits[0]?.summary).toMatch(
      /Uploaded by class\.teacher@example\.invalid on behalf of Synthetic Subject Teacher B/,
    );
    expect(result.workspace.subjects[0]?.teacherLabel).toBe('Synthetic Subject Teacher B');
  });

  it('refuses to create an unmatched canonical learner when a roster is required', () => {
    const analysis = parseWorkbook(workbook('UNKNOWN LEARNER'), 'unknown.xlsx');
    const base = makeWorkspace({ learnerNames: ['ALPHA ONE'] });
    expect(() =>
      commitImport(base, analysis, resolutionFor(analysis), {
        classId: 'class_1',
        requireExistingRoster: true,
        reuseExistingSubjects: true,
      }),
    ).toThrow(/does not create new learners/i);
  });

  it('rejects a workbook whose mark columns do not match the subject scheme', () => {
    const analysis = parseWorkbook(workbook(), 'mismatch.xlsx');
    const base = makeWorkspace({ learnerNames: ['ALPHA ONE'] });
    const sheet = analysis.sheets[0]!;
    // Rename to an existing subject while changing the workbook maxima.
    const mismatch = {
      ...analysis,
      sheets: analysis.sheets.map((item) => ({
        ...item,
        components: item.components.map((component) =>
          component.kind === 'exam' ? { ...component, max: 80 } : component,
        ),
      })),
    };
    expect(() =>
      commitImport(
        base,
        mismatch,
        resolutionFor({ ...analysis, sheets: [sheet] }, 'English Language'),
        {
          classId: 'class_1',
          requireExistingRoster: true,
          reuseExistingSubjects: true,
        },
      ),
    ).toThrow(/does not match the assessment scheme/i);
  });
});
