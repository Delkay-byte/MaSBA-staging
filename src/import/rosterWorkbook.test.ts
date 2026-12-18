import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { createEmptyWorkspace } from '../data/seed';
import { nowIso } from '../domain/ids';
import { buildRosterImport, parseRosterWorkbook, suggestRosterMapping } from './rosterWorkbook';

function rosterWorkbook(): ArrayBuffer {
  const matrix = [
    ['KPOGEDE COMMUNITY SCHOOL'],
    ['Learner Roster'],
    ['Synthetic test data only'],
    ['Term', 'First Term'],
    ['Academic Year', '2026/2027'],
    ['Class', 'Basic 5'],
    [],
    ['Learner Name', 'Admission Number', 'Gender', 'Class', 'Term', 'Academic Year'],
    ['Synthetic Ama', 'SYN-2026-001', 'Girl', 'Basic 5', '1', '2026/2027'],
    ['Synthetic Kofi', 'SYN-2026-002', 'Boy', 'Basic 5', '1', '2026/2027'],
    ['Synthetic Ama', 'SYN-2026-003', 'Girl', 'Basic 5', '1', '2026/2027'],
    ['Synthetic Esi', 'SYN-2026-001', 'Girl', 'Basic 5', '1', '2026/2027'],
    ['', '', '', '', '', ''],
  ];
  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Roster');
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

describe('dedicated roster workbook import', () => {
  it('finds the real header row after title and metadata rows', () => {
    const sheets = parseRosterWorkbook(rosterWorkbook());
    expect(sheets).toHaveLength(1);
    expect(sheets[0]!.titleRows).toBe(7);
    expect(sheets[0]!.headers.slice(0, 3)).toEqual(['Learner Name', 'Admission Number', 'Gender']);
    expect(sheets[0]!.rows).toHaveLength(4);
    expect(sheets[0]!.rowNumbers).toEqual([9, 10, 11, 12]);
    const mapping = suggestRosterMapping(sheets[0]!);
    expect(mapping).toEqual({
      nameColumn: 'Learner Name',
      admissionColumn: 'Admission Number',
      genderColumn: 'Gender',
    });
  });

  it('flags duplicate rows and existing admission numbers without overwriting learners', () => {
    const workspace = createEmptyWorkspace();
    const at = nowIso();
    workspace.classes = [
      { id: 'c1', termId: 't1', name: 'Basic 5', level: 'Basic 5', createdAt: at, updatedAt: at },
    ];
    workspace.learners = [
      {
        id: 'l1',
        classId: 'c1',
        fullName: 'Synthetic Ama',
        normalizedName: 'synthetic ama',
        admissionNumber: 'SYN-2026-001',
        status: 'active',
        createdAt: at,
        updatedAt: at,
      },
    ];
    const sheet = parseRosterWorkbook(rosterWorkbook())[0]!;
    const preview = buildRosterImport({
      workspace,
      classId: 'c1',
      sheet,
      mapping: suggestRosterMapping(sheet),
    });
    expect(preview.rows.map((row) => row.status)).toEqual([
      'existing',
      'ready',
      'duplicate',
      'duplicate',
    ]);
    expect(preview.summary.ready).toBe(1);
    expect(preview.rows[0]!.errors.join(' ')).toMatch(/already exists/i);
  });

  it('uses the shared admission-number validation in the preview', () => {
    const workspace = createEmptyWorkspace();
    const at = nowIso();
    workspace.classes = [
      { id: 'c1', termId: 't1', name: 'Basic 5', level: 'Basic 5', createdAt: at, updatedAt: at },
    ];
    const sheet = {
      name: 'Roster',
      headers: ['Learner Name', 'Admission Number', 'Gender'],
      rows: [
        { 'Learner Name': 'Synthetic One', 'Admission Number': 'X', Gender: 'Girl' },
        { 'Learner Name': 'Synthetic Two', 'Admission Number': 'BAD$VALUE', Gender: 'Boy' },
        { 'Learner Name': 'Synthetic Three', 'Admission Number': 'A'.repeat(41), Gender: 'Boy' },
        {
          'Learner Name': 'Synthetic Four',
          'Admission Number': 'SYN-2026-009',
          Gender: 'Girl',
        },
      ],
      rowNumbers: [2, 3, 4, 5],
      titleRows: 1,
    };
    const preview = buildRosterImport({
      workspace,
      classId: 'c1',
      sheet,
      mapping: {
        nameColumn: 'Learner Name',
        admissionColumn: 'Admission Number',
        genderColumn: 'Gender',
      },
    });
    expect(preview.rows.map((row) => row.status)).toEqual([
      'invalid',
      'invalid',
      'invalid',
      'ready',
    ]);
    expect(preview.rows[0]!.errors.join(' ')).toMatch(/too short/i);
    expect(preview.rows[1]!.errors.join(' ')).toMatch(/letters, numbers/i);
    expect(preview.rows[2]!.errors.join(' ')).toMatch(/maximum 40/i);
  });
});
