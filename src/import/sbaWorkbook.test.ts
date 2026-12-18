import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { createEmptyWorkspace, createDefaultScheme } from '../data/seed';
import { nowIso } from '../domain/ids';
import { buildSbaImport, parseSbaWorkbook, suggestMapping } from './sbaWorkbook';

function workbook(rows: Record<string, unknown>[], sheetName = 'SBA') {
  const sheet = XLSX.utils.json_to_sheet(rows);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, sheetName);
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

function fixture() {
  const workspace = createEmptyWorkspace();
  const at = nowIso();
  const scheme = createDefaultScheme('scheme1');
  workspace.schemes = [scheme];
  workspace.classes = [
    { id: 'c1', termId: 't1', name: 'Basic 6 A', level: 'Basic 6', createdAt: at, updatedAt: at },
  ];
  workspace.learners = [
    {
      id: 'l1',
      classId: 'c1',
      fullName: 'Ama Serwaa',
      normalizedName: 'ama serwaa',
      masterId: 'm1',
      status: 'active',
      createdAt: at,
      updatedAt: at,
    },
    {
      id: 'l2',
      classId: 'c1',
      fullName: 'Amar Serwaa',
      normalizedName: 'amar serwaa',
      masterId: 'm2',
      status: 'active',
      createdAt: at,
      updatedAt: at,
    },
    {
      id: 'l3',
      classId: 'c1',
      fullName: 'Kofi Mensah',
      normalizedName: 'kofi mensah',
      masterId: 'm3',
      status: 'active',
      createdAt: at,
      updatedAt: at,
    },
  ];
  workspace.subjects = [
    {
      id: 's1',
      classId: 'c1',
      name: 'MATHS',
      code: 'MATH',
      schemeId: scheme.id,
      includeInOverall: true,
      assignedToMe: true,
      createdAt: at,
      updatedAt: at,
    },
  ];
  return workspace;
}

const headers = ['Learner Name', 'Test 1', 'Group Work', 'Test 2', 'Project Work', 'Terminal Exam'];

describe('SBA workbook parsing and mapping', () => {
  it('supports multiple worksheets and suggests columns', () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet([{ 'Learner Name': 'Ama Serwaa', 'Test 1': 10 }]),
      'Term 1',
    );
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet([{ 'Learner Name': 'Kofi Mensah', 'Test 1': 12 }]),
      'Term 2',
    );
    const parsed = parseSbaWorkbook(
      XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer,
    );
    expect(parsed.map((sheet) => sheet.name)).toEqual(['Term 1', 'Term 2']);
    const mapping = suggestMapping(parsed[0], createDefaultScheme('scheme1').components);
    expect(mapping.nameColumn).toBe('Learner Name');
    expect(mapping.componentColumns['scheme1_test1']).toBe('Test 1');
  });

  it('maps by stable id, flags ambiguity, duplicates and invalid marks', () => {
    const workspace = fixture();
    const sheet = parseSbaWorkbook(
      workbook(
        [
          {
            'Learner Name': 'Ama Serwaa',
            'Learner ID': 'm1',
            'Test 1': 18,
            'Group Work': 10,
            'Test 2': 9,
            'Project Work': 10,
            'Terminal Exam': 80,
          },
          {
            'Learner Name': 'Amar Serwaa',
            'Learner ID': 'm2',
            'Test 1': 12,
            'Group Work': 8,
            'Test 2': 7,
            'Project Work': 9,
            'Terminal Exam': 60,
          },
          {
            'Learner Name': 'Ama Serwaa',
            'Learner ID': 'm1',
            'Test 1': 18,
            'Group Work': 10,
            'Test 2': 9,
            'Project Work': 10,
            'Terminal Exam': 80,
          },
          { 'Learner Name': 'Unknown Learner', 'Test 1': 5 },
          { 'Learner Name': 'Kofi Mensah', 'Learner ID': 'm3', 'Test 1': 21, 'Terminal Exam': 120 },
          {
            'Learner Name': 'Kofi Mensah',
            'Learner ID': 'm3',
            'Test 1': 4.567,
            'Terminal Exam': 10,
          },
        ],
        'SBA',
      ),
    )[0];
    const mapping = suggestMapping(sheet, createDefaultScheme('scheme1').components);
    const result = buildSbaImport({ workspace, classId: 'c1', subjectId: 's1', sheet, mapping });
    expect(result.preview[0].status).toBe('new');
    expect(result.preview[0].matchedLearnerId).toBe('l1');
    expect(result.preview[1].matchedLearnerId).toBe('l2');
    expect(result.preview[0].values['scheme1_exam']).toBe(80);
    expect(result.preview.find((row) => row.rawName === 'Unknown Learner')?.status).toBe(
      'unmatched',
    );
    expect(result.preview.some((row) => row.status === 'duplicate')).toBe(true);
    expect(
      result.preview.some((row) => row.errors.some((error) => error.includes('Maximum'))),
    ).toBe(true);
    expect(
      result.preview.some((row) => row.errors.some((error) => error.includes('decimal'))),
    ).toBe(true);
    expect(result.operations.length).toBeGreaterThan(0);
  });

  it('accepts decimal marks with binary floating-point noise and rejects over-precision', () => {
    const workspace = fixture();
    const sheet = parseSbaWorkbook(
      workbook([
        {
          'Learner Name': 'Ama Serwaa',
          'Learner ID': 'm1',
          'Test 1': 12.3,
          'Group Work': 8.7,
          'Test 2': 9.9,
          'Project Work': 7,
          'Terminal Exam': 59.9,
        },
        {
          'Learner Name': 'Kofi Mensah',
          'Learner ID': 'm3',
          'Test 1': 12.345,
          'Terminal Exam': 50,
        },
      ]),
    )[0];
    const mapping = suggestMapping(sheet, createDefaultScheme('scheme1').components);
    const result = buildSbaImport({ workspace, classId: 'c1', subjectId: 's1', sheet, mapping });
    expect(result.preview[0].status).toBe('new');
    expect(result.preview[0].values['scheme1_test1']).toBe(12.3);
    expect(result.preview[0].values['scheme1_group']).toBe(8.7);
    expect(result.preview[0].values['scheme1_exam']).toBe(59.9);
    expect(result.preview[1].status).toBe('invalid');
    expect(result.preview[1].errors.join(' ')).toMatch(/decimal/i);
  });

  it('preserves blank versus zero and uses idempotent operation ids', () => {
    const workspace = fixture();
    const sheet = parseSbaWorkbook(
      workbook([
        {
          'Learner Name': 'Ama Serwaa',
          'Learner ID': 'm1',
          'Test 1': 0,
          'Group Work': '',
          'Test 2': 5,
          'Project Work': 7,
          'Terminal Exam': 50,
        },
      ]),
    )[0];
    const mapping = suggestMapping(sheet, createDefaultScheme('scheme1').components);
    const first = buildSbaImport({ workspace, classId: 'c1', subjectId: 's1', sheet, mapping });
    const second = buildSbaImport({ workspace, classId: 'c1', subjectId: 's1', sheet, mapping });
    expect(first.preview[0].values['scheme1_test1']).toBe(0);
    expect(first.preview[0].values['scheme1_group']).toBeNull();
    expect(first.operations.map((operation) => operation.operationId)).toEqual(
      second.operations.map((operation) => operation.operationId),
    );
    expect(new Set(first.operations.map((operation) => operation.operationId)).size).toBe(
      first.operations.length,
    );
  });

  it('records existing marks as updates without changing them before confirmation', () => {
    const workspace = fixture();
    const at = nowIso();
    workspace.marks['s1::l1::scheme1_test1'] = {
      subjectId: 's1',
      learnerId: 'l1',
      componentId: 'scheme1_test1',
      value: 12,
      updatedAt: at,
    };
    const sheet = parseSbaWorkbook(
      workbook([
        { 'Learner Name': 'Ama Serwaa', 'Learner ID': 'm1', 'Test 1': 14, 'Terminal Exam': 40 },
      ]),
    )[0];
    const mapping = suggestMapping(sheet, createDefaultScheme('scheme1').components);
    const result = buildSbaImport({ workspace, classId: 'c1', subjectId: 's1', sheet, mapping });
    expect(result.preview[0].status).toBe('update');
    expect(result.preview[0].hasExisting).toBe(true);
    const markOp = result.operations.find(
      (operation) => operation.payload.entityId === 's1::l1::scheme1_test1',
    );
    expect(markOp?.payload).toMatchObject({ value: 14, baseValue: 12 });
    expect(workspace.marks['s1::l1::scheme1_test1'].value).toBe(12);
  });

  it('stops duplicate exact names for manual confirmation and never fuzzy-matches a spelling variation', () => {
    const workspace = fixture();
    const at = nowIso();
    workspace.learners.push({
      id: 'l4',
      classId: 'c1',
      fullName: 'Ama Serwaa',
      normalizedName: 'ama serwaa',
      masterId: 'm4',
      admissionNumber: 'SYN-004',
      status: 'active',
      createdAt: at,
      updatedAt: at,
    });
    const sheet = parseSbaWorkbook(
      workbook([
        { 'Learner Name': 'Ama Serwaa', 'Test 1': 10, 'Terminal Exam': 50 },
        { 'Learner Name': 'Ama Serwa', 'Test 1': 10, 'Terminal Exam': 50 },
      ]),
    )[0];
    const mapping = suggestMapping(sheet, createDefaultScheme('scheme1').components);
    const result = buildSbaImport({ workspace, classId: 'c1', subjectId: 's1', sheet, mapping });
    expect(result.preview[0].status).toBe('ambiguous');
    expect(result.preview[0].matchedLearnerId).toBeNull();
    expect(result.preview[1].status).toBe('unmatched');
    expect(result.preview[1].matchedLearnerId).toBeNull();
    expect(result.operations.length).toBe(0);
    const resolved = buildSbaImport({
      workspace,
      classId: 'c1',
      subjectId: 's1',
      sheet,
      mapping,
      manualMatches: { 2: 'l4' },
    });
    expect(resolved.preview[0].matchedLearnerId).toBe('l4');
    expect(resolved.preview[0].status).toBe('new');
  });

  it('matches admission number before exact name and never uses roster position', () => {
    const workspace = fixture();
    workspace.learners[0]!.admissionNumber = 'SYN-2026-001';
    workspace.learners[1]!.admissionNumber = 'SYN-2026-002';
    const sheet = parseSbaWorkbook(
      workbook([
        {
          'Learner Name': 'Amar Serwaa',
          'Admission Number': 'SYN-2026-001',
          'Test 1': 10,
          'Terminal Exam': 50,
        },
        { 'Learner Name': 'Kofi Mensah', 'Admission Number': '1', 'Test 1': 10 },
      ]),
    )[0];
    const mapping = suggestMapping(sheet, createDefaultScheme('scheme1').components);
    expect(mapping.rollColumn).toBe('Admission Number');
    const result = buildSbaImport({ workspace, classId: 'c1', subjectId: 's1', sheet, mapping });
    expect(result.preview[0].matchedLearnerId).toBe('l1');
    expect(result.preview[0].matchMethod).toBe('admission-number');
    expect(result.preview[1].matchedLearnerId).toBeNull();
    expect(result.preview[1].status).toBe('unmatched');
  });
});

describe('target boundaries', () => {
  it('does not infer the target class from the filename', () => {
    const workspace = fixture();
    const sheet = parseSbaWorkbook(
      workbook(
        [{ 'Learner Name': 'Ama Serwaa', 'Learner ID': 'm1', 'Test 1': 10 }],
        'Basic 9 final',
      ),
    )[0];
    const mapping = suggestMapping(sheet, createDefaultScheme('scheme1').components);
    const result = buildSbaImport({ workspace, classId: 'c1', subjectId: 's1', sheet, mapping });
    expect(result.preview[0].matchedLearnerId).toBe('l1');
    expect(result.operations.every((operation) => operation.payload.classId === 'c1')).toBe(true);
    expect(headers.length).toBe(6);
  });
});
