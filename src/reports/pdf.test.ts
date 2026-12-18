import { describe, expect, it } from 'vitest';
import { buildReportSheet, emptyManualFields } from '../domain/reportSheet';
import { createEmptyWorkspace, createDefaultScheme } from '../data/seed';
import { nowIso } from '../domain/ids';
import { artifactToBytes, verifyArtifactBytes } from './issuedRecovery';
import { bytesToBase64, renderReportPdf, sha256Hex } from './pdf';

function pdfLatin1(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
}

/** Decodes literal PDF strings and returns the visible text of all operations. */
function pdfVisibleText(bytes: Uint8Array): string {
  const source = pdfLatin1(bytes);
  const parts: string[] = [];
  const re = /\(((?:\\.|[^\\)])*)\)\s*Tj/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source))) {
    parts.push(
      match[1]!
        .replace(/\\([()\\])/g, '$1')
        .replace(/\\([0-7]{3})/g, (_all, octal: string) =>
          String.fromCharCode(Number.parseInt(octal, 8)),
        ),
    );
  }
  return parts.join('\n');
}

function fixture() {
  const workspace = createEmptyWorkspace();
  const at = nowIso();
  workspace.academicYears = [{ id: 'y1', name: '2026/2027', createdAt: at, updatedAt: at }];
  workspace.terms = [
    {
      id: 't1',
      academicYearId: 'y1',
      name: 'First Term',
      sequence: 1,
      createdAt: at,
      updatedAt: at,
    },
  ];
  workspace.classes = [
    {
      id: 'c1',
      termId: 't1',
      name: 'Basic 6 A',
      level: 'UPPER PRIMARY',
      createdAt: at,
      updatedAt: at,
    },
  ];
  const scheme = createDefaultScheme('scheme1');
  workspace.schemes = [scheme];
  workspace.learners = [
    {
      id: 'l1',
      classId: 'c1',
      fullName:
        'Synthetic Learner With A Very Long Name That Must Not Be Clipped On The Official Sheet',
      normalizedName: 'synthetic learner',
      status: 'active',
      createdAt: at,
      updatedAt: at,
    },
  ];
  workspace.subjects = [
    'ENGLISH LANGUAGE',
    'EWE',
    'MATHS',
    'SCIENCE',
    'HISTORY',
    'COMPUTING',
    'RELIGIOUS AND MORAL EDUCATION (RME)',
    'CREATIVE ARTS',
    'FRENCH',
  ].map((name, index) => ({
    id: `s${index}`,
    classId: 'c1',
    name,
    code: `S${index}`,
    schemeId: scheme.id,
    includeInOverall: true,
    assignedToMe: true,
    createdAt: at,
    updatedAt: at,
  }));
  for (const subject of workspace.subjects) {
    for (const component of scheme.components) {
      workspace.marks[`${subject.id}::l1::${component.id}`] = {
        subjectId: subject.id,
        learnerId: 'l1',
        componentId: component.id,
        value: component.kind === 'exam' ? 80 : 10,
        updatedAt: at,
      };
    }
  }
  return workspace;
}

describe('deterministic official PDF', () => {
  it('builds an exact A4 PDF with all official sections and ten-subject content', () => {
    const workspace = fixture();
    const sheet = buildReportSheet(workspace, 'c1', 'l1', {
      manual: {
        ...emptyManualFields(),
        attendance: '90',
        outOf: '100',
        attitudeConduct: 'Good conduct',
        interest: 'Science',
        classTeacherRemarks:
          'A very long class teacher remark that must wrap over several lines without being clipped.',
        promotedTo: 'Basic 7',
      },
      nextTermBegins: '12 January 2027',
      signature: 'data:image/png;base64,AAA',
      signatureVersion: '1',
    })!;
    expect(sheet.subjects).toHaveLength(9);
    const first = renderReportPdf(sheet, { badge: null, signature: null });
    const second = renderReportPdf(sheet, { badge: null, signature: null });
    expect(bytesToBase64(first)).toBe(bytesToBase64(second));
    const text = pdfLatin1(first);
    const visible = pdfVisibleText(first);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/MediaBox [0 0 595.28 841.89]');
    expect(visible).toContain('Kpogede Community School');
    expect(visible).toContain('UPPER PRIMARY');
    // Headers wrap inside narrow cells, so every word must be present.
    expect(visible).toMatch(/CLASS &[\s\S]*HOME[\s\S]*WORK[\s\S]*SCORE[\s\S]*\(50%\)/);
    expect(visible).toMatch(/EXAMS[\s\S]*SCORE[\s\S]*\(50%\)/);
    expect(visible).toMatch(/POSITION[\s\S]*SUBJECT/);
    expect(visible).toContain('ADVANCE (A)');
    expect(visible).toContain('BEGINNING (B)');
    expect(visible).toContain('CLASS TEACHER');
  });

  it('does not clip a ten-subject report and paginates overflow onto another A4 page', () => {
    const workspace = fixture();
    workspace.subjects.push({
      id: 's9',
      classId: 'c1',
      name: 'OWOP',
      code: 'OWOP',
      schemeId: 'scheme1',
      includeInOverall: true,
      assignedToMe: true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    });
    for (const component of workspace.schemes[0]!.components) {
      workspace.marks[`s9::l1::${component.id}`] = {
        subjectId: 's9',
        learnerId: 'l1',
        componentId: component.id,
        value: component.kind === 'exam' ? 80 : 10,
        updatedAt: nowIso(),
      };
    }
    workspace.classes[0]!.owopEnabled = true;
    workspace.classes[0]!.level = 'KG';
    const sheet = buildReportSheet(workspace, 'c1', 'l1', {
      // Long enough to guarantee overflow onto a second A4 page, so the
      // pagination path is genuinely exercised instead of silently clipping.
      manual: { ...emptyManualFields(), classTeacherRemarks: 'Long remarks '.repeat(400) },
      signature: 'data:image/png;base64,AAA',
      signatureVersion: '1',
    })!;
    expect(sheet.subjects).toHaveLength(10);
    const bytes = renderReportPdf(sheet, { badge: null, signature: null });
    const text = pdfLatin1(bytes);
    const visible = pdfVisibleText(bytes);
    const pages = text.match(/\/Type \/Page\b/g) ?? [];
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(text).toContain('/MediaBox [0 0 595.28 841.89]');
    expect(visible).toContain('Long remarks');
    expect(visible).toContain('Synthetic Learner With A Very Long Name');
    expect(visible).toContain('BEGINNING (B)');
  });

  it('converts chunked artifacts and rejects a tampered PDF checksum', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const digest = await sha256Hex(bytes);
    const chunks = [
      { chunkIndex: 0, data: bytesToBase64(bytes.slice(0, 3)) },
      { chunkIndex: 1, data: bytesToBase64(bytes.slice(3)) },
    ];
    expect(artifactToBytes({ chunks, byteLength: 6, checksum: digest })).toEqual(bytes);
    await expect(verifyArtifactBytes(bytes, digest)).resolves.toBeUndefined();
    await expect(verifyArtifactBytes(bytes, '0'.repeat(64))).rejects.toThrow(/checksum/i);
  });
});
