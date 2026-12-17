import * as XLSX from 'xlsx';
import type {
  AssessmentComponent,
  AssessmentScheme,
  ClassGroup,
  Learner,
  MarkEntry,
  Subject,
  Workspace,
} from '../domain/types';
import { markKey } from '../domain/types';
import { newId, normalizeName, nowIso } from '../domain/ids';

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
  raw: unknown;
  value: number | null;
  issue?: string;
}

export interface ParsedLearnerRow {
  rowNumber: number;
  name: string;
  marks: Record<number, ParsedMark>;
  gender: 'boy' | 'girl' | 'unspecified';
  issues: string[];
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
  learners: ParsedLearnerRow[];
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

const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/g; // eslint-disable-line no-control-regex -- spreadsheet cells may contain control characters

export function cleanCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim();
}

function headerText(value: unknown): string {
  return cleanCell(value).toUpperCase();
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

function parseNumber(raw: unknown): { value: number | null; issue?: string } {
  if (raw === null || raw === undefined || raw === '') return { value: null };
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { value: null, issue: 'Not a valid number.' };
    if (Math.round(raw * 100) !== raw * 100) {
      return { value: null, issue: 'Use at most 2 decimal places.' };
    }
    return { value: raw };
  }
  const text = cleanCell(raw);
  if (text === '') return { value: null };
  const numeric = Number(text.replace(',', '.'));
  if (!Number.isFinite(numeric)) return { value: null, issue: `"${text}" is not a number.` };
  if (Math.round(numeric * 100) !== numeric * 100) {
    return { value: null, issue: 'Use at most 2 decimal places.' };
  }
  return { value: numeric };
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
    if (components.length === 0) {
      warnings.push(`Sheet "${sheetName}" has no assessment columns with maximum marks.`);
      continue;
    }
    if (components.filter((c) => c.kind === 'exam').length === 0) {
      warnings.push(`Sheet "${sheetName}" has no terminal examination column.`);
    }

    const learners: ParsedLearnerRow[] = [];
    let missingGender = 0;
    for (let index = headerRowIndex + 1; index < rows.length; index += 1) {
      const row = rows[index];
      const name = cleanCell(row[0]);
      if (!name) continue;
      if (/^(legend|class list)/i.test(name)) break;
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
      learners.push({ rowNumber: index + 1, name, marks, gender, issues });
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
      subjectName,
      className: findMetadata(rows, 'Class'),
      termName: findMetadata(rows, 'Term'),
      teacherName: findMetadata(rows, 'Teacher Name'),
      headerRow: headerRowIndex + 1,
      components,
      genderColumnIndex,
      learners,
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
      // A name already present on another sheet is a shared master name.
      if ((keySheets.get(key)?.size ?? 0) > 1) continue;
      // This name is unique to this sheet; look for a close name from another sheet.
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

export function correctParsedMark(
  analysis: ImportAnalysis,
  sheetName: string,
  rowNumber: number,
  columnIndex: number,
  value: number | null,
): ImportAnalysis {
  return {
    ...analysis,
    sheets: analysis.sheets.map((sheet) => {
      if (sheet.sheetName !== sheetName) return sheet;
      return {
        ...sheet,
        learners: sheet.learners.map((learner) => {
          if (learner.rowNumber !== rowNumber) return learner;
          const mark = learner.marks[columnIndex];
          if (!mark) return learner;
          const component = sheet.components.find((c) => c.columnIndex === columnIndex);
          const issue =
            value !== null && component && (value < 0 || value > component.max)
              ? `Mark ${value} is outside 0–${component.max}.`
              : undefined;
          const marks = {
            ...learner.marks,
            [columnIndex]: { ...mark, value, issue },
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
  /** sheet learner name -> master learner name */
  nameAssignments: Record<string, string>;
}

export interface ImportCommitOptions {
  classId?: string;
  className?: string;
  termName?: string;
  teacherName?: string;
  schoolName?: string;
  /** When true, every learner row must match the existing class roster. */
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

/**
 * Commits only after the teacher confirms. The source workbook is never modified.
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

  const firstSheet = analysis.sheets.find((s) => s.sheetName === included[0].sheetName)!;

  // Academic structure: reuse the active class, or create one.
  let classId = options.classId ?? workspace.settings.activeClassId ?? undefined;
  if (!classId) {
    const yearId = workspace.academicYears[0]?.id ?? newId('year');
    if (workspace.academicYears.length === 0) {
      workspace.academicYears.push({
        id: yearId,
        name: String(new Date().getFullYear()),
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }
    const termId = newId('term');
    workspace.terms.push({
      id: termId,
      academicYearId: yearId,
      name: options.termName || firstSheet.termName || 'First Term',
      sequence: workspace.terms.length + 1,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    classId = newId('class');
    const cls: ClassGroup = {
      id: classId,
      termId,
      name: options.className || firstSheet.className || 'Imported Class',
      level: firstSheet.className || 'Imported',
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    workspace.classes.push(cls);
    workspace.settings.activeAcademicYearId = yearId;
    workspace.settings.activeTermId = termId;
    workspace.settings.activeClassId = classId;
  }

  // Master learners: one record per assigned name.
  const masterByName = new Map<string, Learner>();
  for (const learner of workspace.learners.filter((l) => l.classId === classId)) {
    masterByName.set(normalizeName(learner.fullName), learner);
  }
  if (options.requireExistingRoster) {
    const unmatched: string[] = [];
    for (const resolution of included) {
      const sheet = analysis.sheets.find((s) => s.sheetName === resolution.sheetName)!;
      for (const row of sheet.learners) {
        const assigned = resolution.nameAssignments[row.name] ?? row.name;
        if (!masterByName.has(normalizeName(assigned))) {
          unmatched.push(`${assigned} (${sheet.sheetName})`);
        }
      }
    }
    if (unmatched.length > 0) {
      const preview = [...new Set(unmatched)].slice(0, 8).join(', ');
      throw new Error(
        `${unmatched.length} learner row(s) do not match the existing class roster: ${preview}${unmatched.length > 8 ? '…' : ''}. Add learners on the Learners page first. The marks importer does not create new learners automatically.`,
      );
    }
  }
  const assignmentToLearner = new Map<string, Learner>();
  const genderByLearner = new Map<string, 'boy' | 'girl'>();
  const genderConflicts = new Set<string>();
  for (const resolution of included) {
    const sheet = analysis.sheets.find((s) => s.sheetName === resolution.sheetName)!;
    for (const row of sheet.learners) {
      const assigned = resolution.nameAssignments[row.name] ?? row.name;
      const key = normalizeName(assigned);
      let learner = masterByName.get(key);
      if (!learner) {
        learner = {
          id: newId('learner'),
          classId: classId!,
          fullName: assigned,
          normalizedName: key,
          masterId: '',
          gender: row.gender,
          status: 'active',
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        learner.masterId = learner.id;
        workspace.learners.push(learner);
        masterByName.set(key, learner);
      }
      if (row.gender !== 'unspecified') {
        const recorded = genderByLearner.get(learner.id);
        if (recorded && recorded !== row.gender) genderConflicts.add(learner.id);
        else genderByLearner.set(learner.id, row.gender);
      }
      assignmentToLearner.set(`${resolution.sheetName}::${row.rowNumber}`, learner);
    }
  }
  for (const id of genderConflicts) {
    const learner = workspace.learners.find((item) => item.id === id);
    if (learner) learner.gender = 'unspecified';
  }
  for (const [id, gender] of genderByLearner) {
    if (genderConflicts.has(id)) continue;
    const learner = workspace.learners.find((item) => item.id === id);
    if (learner && (learner.gender === 'unspecified' || !learner.gender)) {
      learner.gender = gender;
    }
  }

  let markCount = 0;
  const subjectsByName = new Map(
    workspace.subjects
      .filter((subject) => subject.classId === classId)
      .map((subject) => [normalizeName(subject.name), subject] as const),
  );
  for (const resolution of included) {
    const sheet = analysis.sheets.find((s) => s.sheetName === resolution.sheetName)!;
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
        classId: classId!,
        name: resolution.subjectName,
        code: resolution.subjectName.slice(0, 3).toUpperCase(),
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
      const learner = assignmentToLearner.get(`${resolution.sheetName}::${row.rowNumber}`);
      if (!learner) continue;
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
          learnerId: learner.id,
          subjectId: subject.id,
          componentId: component.id,
          value: mark.value,
          updatedAt: timestamp,
        };
        workspace.marks[markKey(subject.id, learner.id, component.id)] = entry;
        markCount += 1;
      });
    }
    // Keep the subject label for records combined from another teacher, but
    // never change who is assigned in the cloud. The audit summary records the
    // actual uploader and the teacher who prepared the workbook.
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
      learners: new Set([...assignmentToLearner.values()].map((l) => l.id)).size,
      subjects: included.length,
      marks: markCount,
      skippedSheets: resolutions.filter((r) => !r.include).map((r) => r.sheetName),
    },
  };
}
