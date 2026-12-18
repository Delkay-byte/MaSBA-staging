/**
 * SBA workbook import. Parsing is local and side-effect free.
 *
 * Matching uses, in order: stable MaSBA learner ID, stored admission number,
 * exact normalised full name, then manual confirmation. Roster array position
 * is never an identity. No fuzzy name matching and no automatic learner
 * creation happen here.
 */
import * as XLSX from 'xlsx';
import type { AssessmentComponent, Workspace } from '../domain/types';
import { markKey } from '../domain/types';
import { normalizeName, nowIso } from '../domain/ids';
import { validateMarkValue } from '../domain/assessment';
import { canonicalMarkValue, hasAtMostDecimalPlaces } from '../../convex/lib/assessment';
import type { CollabOutboxRecord } from '../offline/types';

const MAX_ROWS = 5000;
const MAX_DECIMALS = 2;

export interface SbaSheet {
  name: string;
  headers: string[];
  rows: Record<string, unknown>[];
}

export interface SbaMapping {
  learnerIdColumn: string | null;
  nameColumn: string | null;
  rollColumn: string | null;
  componentColumns: Record<string, string>;
}

export type SbaRowStatus =
  'ready' | 'unmatched' | 'ambiguous' | 'duplicate' | 'invalid' | 'update' | 'new';

export interface SbaPreviewRow {
  rowNumber: number;
  rawName: string;
  rawLearnerId: string;
  rawRoll: string;
  matchedLearnerId: string | null;
  matchMethod: 'stable-id' | 'admission-number' | 'exact-name' | 'manual' | null;
  candidates: string[];
  status: SbaRowStatus;
  values: Record<string, number | null>;
  errors: string[];
  hasExisting: boolean;
}

function clean(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim();
}

function normalizeAdmission(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toUpperCase();
}

function parseNumber(raw: unknown): number | null {
  const text = clean(raw).replace(/,/g, '.');
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value)) return Number.NaN;
  if (!hasAtMostDecimalPlaces(value, MAX_DECIMALS)) return Number.NaN;
  return canonicalMarkValue(value, MAX_DECIMALS);
}

/** Macro- and link-free values only; formulas are never evaluated. */
export function parseSbaWorkbook(buffer: ArrayBuffer): SbaSheet[] {
  const workbook = XLSX.read(buffer, { type: 'array', cellFormula: false, cellHTML: false });
  return workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: null,
      raw: true,
    });
    const headers = Object.keys(rows[0] ?? {});
    return { name, headers, rows: rows.slice(0, MAX_ROWS) };
  });
}

const NAME_HINTS = ['learner name', 'student name', 'learner', 'student', 'name', 'pupil'];
const ID_HINTS = ['learner id', 'student id', 'master id', 'masba id', 'id'];
const ROLL_HINTS = [
  'admission number',
  'admission no',
  'admission',
  'roll number',
  'roll',
  'index',
];

function findHeader(headers: string[], hints: string[]): string | null {
  for (const hint of hints) {
    const exact = headers.find((header) => header.trim().toLowerCase() === hint);
    if (exact) return exact;
  }
  return (
    headers.find((header) => {
      const normalized = header.trim().toLowerCase();
      return hints.some((hint) => normalized.includes(hint));
    }) ?? null
  );
}

export function suggestMapping(sheet: SbaSheet, components: AssessmentComponent[]): SbaMapping {
  const nameColumn = findHeader(sheet.headers, NAME_HINTS);
  const learnerIdColumn = findHeader(sheet.headers, ID_HINTS);
  const rollColumn = findHeader(sheet.headers, ROLL_HINTS);
  const componentColumns: Record<string, string> = {};
  for (const component of components) {
    const normalized = component.name.toLowerCase();
    const header = sheet.headers.find((candidate) => {
      const value = candidate.toLowerCase();
      if (
        [nameColumn, learnerIdColumn, rollColumn]
          .filter(Boolean)
          .some((excluded) => excluded!.toLowerCase() === value)
      ) {
        return false;
      }
      return value === normalized || value.includes(normalized) || normalized.includes(value);
    });
    if (header) componentColumns[component.id] = header;
  }
  return { learnerIdColumn, nameColumn, rollColumn, componentColumns };
}

interface MatchResult {
  ids: string[];
  method: SbaPreviewRow['matchMethod'];
  reason?: string;
}

function matchLearner(
  workspace: Workspace,
  classId: string,
  raw: { learnerId: string; name: string; roll: string },
  manualLearnerId?: string,
): MatchResult {
  const roster = workspace.learners.filter(
    (learner) => learner.classId === classId && learner.status === 'active',
  );
  if (manualLearnerId) {
    const manual = roster.find((learner) => learner.id === manualLearnerId);
    if (manual) return { ids: [manual.id], method: 'manual' };
    return { ids: [], method: null, reason: 'The selected learner is not active in this class.' };
  }
  if (raw.learnerId) {
    const exact = roster.filter(
      (learner) => learner.id === raw.learnerId || learner.masterId === raw.learnerId,
    );
    if (exact.length === 1) return { ids: [exact[0]!.id], method: 'stable-id' };
    if (exact.length > 1) return { ids: exact.map((learner) => learner.id), method: 'stable-id' };
    // An identifier was supplied but does not identify a learner in this
    // class. Do not silently fall back to a name match; stop for confirmation.
    return {
      ids: [],
      method: null,
      reason: 'The supplied MaSBA learner ID is not active in this class; confirm manually.',
    };
  }
  if (raw.roll) {
    const target = normalizeAdmission(raw.roll);
    const admissionMatches = roster.filter(
      (learner) =>
        learner.admissionNumber && normalizeAdmission(learner.admissionNumber) === target,
    );
    if (admissionMatches.length === 1) {
      return { ids: [admissionMatches[0]!.id], method: 'admission-number' };
    }
    if (admissionMatches.length > 1) {
      return {
        ids: admissionMatches.map((learner) => learner.id),
        method: 'admission-number',
      };
    }
    // The workbook gives an admission/roll number that does not match the
    // canonical roster. Never fall back to roster position or a name guess.
    return {
      ids: [],
      method: null,
      reason: 'The supplied admission/roll number is not in this class; confirm manually.',
    };
  }
  if (raw.name) {
    const normalized = normalizeName(raw.name);
    const exact = roster.filter((learner) => normalizeName(learner.fullName) === normalized);
    if (exact.length === 1) return { ids: [exact[0]!.id], method: 'exact-name' };
    if (exact.length > 1) return { ids: exact.map((learner) => learner.id), method: 'exact-name' };
  }
  return { ids: [], method: null };
}

export interface SbaImportResult {
  preview: SbaPreviewRow[];
  operations: CollabOutboxRecord[];
  summary: {
    ready: number;
    updates: number;
    invalid: number;
    unmatched: number;
    ambiguous: number;
    duplicate: number;
  };
}

/**
 * Build a full preview plus the exact operations that a confirmed import would
 * enqueue. Calling this never mutates the workspace or the outbox.
 */
export function buildSbaImport(args: {
  workspace: Workspace;
  classId: string;
  subjectId: string;
  sheet: SbaSheet;
  mapping: SbaMapping;
  manualMatches?: Record<number, string>;
}): SbaImportResult {
  const { workspace, classId, subjectId, sheet, mapping, manualMatches = {} } = args;
  const subject = workspace.subjects.find((entry) => entry.id === subjectId);
  const scheme = workspace.schemes.find((entry) => entry.id === subject?.schemeId);
  const components = scheme?.components ?? [];
  const seenLearners = new Set<string>();
  const seenRawRows = new Map<string, number>();
  const preview: SbaPreviewRow[] = [];
  const operations: CollabOutboxRecord[] = [];
  const summary = { ready: 0, updates: 0, invalid: 0, unmatched: 0, ambiguous: 0, duplicate: 0 };

  sheet.rows.forEach((row, index) => {
    const rowNumber = index + 2;
    const rawName = clean(row[mapping.nameColumn ?? '']);
    const rawLearnerId = clean(row[mapping.learnerIdColumn ?? '']);
    const rawRoll = clean(row[mapping.rollColumn ?? '']);
    const match = matchLearner(
      workspace,
      classId,
      { learnerId: rawLearnerId, name: rawName, roll: rawRoll },
      manualMatches[rowNumber],
    );
    const candidates = match.ids;
    const matchedLearnerId = match.ids.length === 1 ? match.ids[0]! : null;
    const values: Record<string, number | null> = {};
    const valueErrors: string[] = [];
    const duplicateErrors: string[] = [];
    const errors: string[] = [];

    for (const component of components) {
      const column = mapping.componentColumns[component.id];
      if (!column) continue;
      const parsed = parseNumber(row[column]);
      values[component.id] = parsed;
      if (parsed !== null) {
        const validation = validateMarkValue(parsed, component.max, MAX_DECIMALS);
        if (!validation.ok) {
          valueErrors.push(`${component.name}: ${validation.message ?? 'invalid mark'}`);
        }
      }
    }
    if (Object.values(values).some((value) => Number.isNaN(value))) {
      valueErrors.push('Use at most two decimal places and numeric marks.');
    }
    const matchError = !matchedLearnerId
      ? (match.reason ??
        (candidates.length > 1
          ? 'Ambiguous learner match — confirm one.'
          : 'No matching learner in this class.'))
      : null;
    if (matchError) errors.push(matchError);
    errors.unshift(...valueErrors);

    // The same canonical learner cannot appear twice in one workbook.
    if (matchedLearnerId) {
      if (seenLearners.has(matchedLearnerId)) {
        duplicateErrors.push('Duplicate learner row in workbook.');
      }
      seenLearners.add(matchedLearnerId);
    } else {
      const rawKey = `${normalizeName(rawName)}::${normalizeAdmission(rawRoll)}::${rawLearnerId}`;
      if (rawName && seenRawRows.has(rawKey)) {
        duplicateErrors.push('Duplicate row in workbook.');
      }
      if (rawName) seenRawRows.set(rawKey, rowNumber);
    }
    errors.push(...duplicateErrors);

    const hasExisting = components.some(
      (component) =>
        workspace.marks[markKey(subjectId, matchedLearnerId ?? '', component.id)] !== undefined,
    );
    const pendingChanges = components.filter((component) => {
      const value = values[component.id];
      if (value === undefined || value === null || matchedLearnerId === null) return false;
      const base =
        workspace.marks[markKey(subjectId, matchedLearnerId, component.id)]?.value ?? null;
      return base !== value;
    });
    let status: SbaRowStatus = 'ready';
    if (duplicateErrors.length > 0) status = 'duplicate';
    else if (valueErrors.length > 0) status = 'invalid';
    else if (!matchedLearnerId) status = candidates.length > 1 ? 'ambiguous' : 'unmatched';
    else if (hasExisting && pendingChanges.length > 0) status = 'update';
    else status = 'new';

    if (status === 'update' || status === 'new') {
      summary[status === 'update' ? 'updates' : 'ready'] += 1;
      for (const component of components) {
        const value = values[component.id];
        if (value === undefined || value === null) continue;
        const key = markKey(subjectId, matchedLearnerId!, component.id);
        const baseValue = workspace.marks[key]?.value ?? null;
        if (baseValue === value) continue;
        // Stable across retries, distinct when the base mark or target differs.
        const operationId = `sba:${classId}:${subjectId}:${matchedLearnerId}:${component.id}:${baseValue ?? 'blank'}:${value}`;
        const at = nowIso();
        operations.push({
          operationId,
          payload: {
            entityType: 'mark',
            operationId,
            classId,
            entityId: key,
            action: 'upsert',
            subjectClientId: subjectId,
            learnerClientId: matchedLearnerId!,
            componentClientId: component.id,
            value,
            baseValue,
          },
          status: 'pending',
          retryCount: 0,
          currentValue: baseValue,
          createdAt: at,
          updatedAt: at,
        });
      }
    } else if (status === 'invalid') summary.invalid += 1;
    else if (status === 'unmatched') summary.unmatched += 1;
    else if (status === 'ambiguous') summary.ambiguous += 1;
    else summary.duplicate += 1;

    preview.push({
      rowNumber,
      rawName,
      rawLearnerId,
      rawRoll,
      matchedLearnerId,
      matchMethod: match.method,
      candidates,
      status,
      values,
      errors,
      hasExisting,
    });
  });

  return { preview, operations, summary };
}
