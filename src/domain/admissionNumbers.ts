import type { Learner, Workspace } from './types';

export const ADMISSION_NUMBER_MAX_LENGTH = 40;
export type AdmissionMode = 'auto' | 'manual';

const ADMISSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/;
const PROVISIONAL_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function cleanAdmissionNumber(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function normalizeAdmissionNumber(value: string): string {
  return cleanAdmissionNumber(value).toUpperCase();
}

export function validateAdmissionNumberFormat(value: string): string | null {
  const cleaned = cleanAdmissionNumber(value);
  if (!cleaned) return 'Enter an admission number.';
  if (cleaned.length < 2) return 'Admission number is too short.';
  if (cleaned.length > ADMISSION_NUMBER_MAX_LENGTH) {
    return `Admission number is too long (maximum ${ADMISSION_NUMBER_MAX_LENGTH} characters).`;
  }
  if (!ADMISSION_PATTERN.test(cleaned)) {
    return 'Use letters, numbers, spaces, hyphens, dots, slashes or underscores only.';
  }
  return null;
}

/**
 * Short readable school prefix derived from the configured school name.
 * Examples: "Kings College School" -> KCS, "Bright Star" -> BS, "Ridge" -> RID.
 */
export function schoolPrefixFromName(schoolName: string): string | null {
  const words = schoolName
    .trim()
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) return null;
  const filler = new Set(['THE', 'OF', 'AND', 'FOR', 'AT', 'IN', 'A', 'AN']);
  const significant = words.filter((word) => !filler.has(word.toUpperCase()));
  const source = significant.length ? significant : words;
  let prefix = source
    .slice(0, 4)
    .map((word) => word[0] ?? '')
    .join('')
    .toUpperCase();
  if (prefix.length === 1) prefix = source[0]!.slice(0, 3).toUpperCase();
  prefix = prefix.replace(/[^A-Z0-9]/g, '');
  if (prefix.length < 2) prefix = source[0]!.slice(0, 3).toUpperCase();
  if (prefix.length < 2) return null;
  return prefix.slice(0, 6);
}

export function localDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

export function formatAdmissionNumber(prefix: string, dateKey: string, sequence: number): string {
  return `${prefix.toUpperCase()}-${dateKey}-${String(sequence).padStart(4, '0')}`;
}

export function maxSequenceForDate(workspace: Workspace, prefix: string, dateKey: string): number {
  const stem = `${prefix.toUpperCase()}-${dateKey}-`;
  let max = 0;
  for (const learner of workspace.learners) {
    if (!learner.admissionNumber) continue;
    const normalized = normalizeAdmissionNumber(learner.admissionNumber);
    if (!normalized.startsWith(stem)) continue;
    const suffix = normalized.slice(stem.length);
    if (!/^\d+$/.test(suffix)) continue;
    max = Math.max(max, Number(suffix));
  }
  return max;
}

export function learnerMasterId(learner: Pick<Learner, 'id' | 'masterId'>): string {
  return learner.masterId || learner.id;
}

/**
 * Returns another learner already using this admission number in the school.
 * The same person (same masterId) may keep their number across promoted
 * classes, but two different learners may never share it.
 */
export function findAdmissionConflict(
  workspace: Workspace,
  admissionNumber: string,
  options: { excludeLearnerId?: string; masterId?: string; classId?: string } = {},
): Learner | undefined {
  const normalized = normalizeAdmissionNumber(admissionNumber);
  if (!normalized) return undefined;
  for (const learner of workspace.learners) {
    if (learner.id === options.excludeLearnerId) continue;
    if (!learner.admissionNumber) continue;
    if (normalizeAdmissionNumber(learner.admissionNumber) !== normalized) continue;
    const sameMaster =
      options.masterId !== undefined && learnerMasterId(learner) === options.masterId;
    const sameClass = options.classId !== undefined && learner.classId === options.classId;
    if (sameClass || !sameMaster) return learner;
  }
  return undefined;
}

function provisionalSuffix(): string {
  const bytes = new Uint8Array(5);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (byte) => PROVISIONAL_ALPHABET[byte % PROVISIONAL_ALPHABET.length]).join(
    '',
  );
}

export interface GeneratedAdmissionResult {
  admissionNumber: string;
  prefix: string;
  dateKey: string;
  provisional: boolean;
}

export type GeneratedAdmissionPreview =
  ({ ok: true } & GeneratedAdmissionResult) | { ok: false; error: string };

/**
 * Builds the next readable admission number for the configured school.
 * When offline and a collision-resistant value is requested, a short random
 * provisional suffix is used so different offline devices cannot collide.
 */
export function previewGeneratedAdmissionNumber(
  workspace: Workspace,
  schoolName: string,
  options: { date?: Date; provisional?: boolean } = {},
): GeneratedAdmissionPreview {
  const prefix = schoolPrefixFromName(schoolName);
  if (!prefix) {
    return {
      ok: false,
      error: 'Configure the school name in Settings or below before generating admission numbers.',
    };
  }
  const dateKey = localDateKey(options.date ?? new Date());
  if (options.provisional) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const candidate = `${prefix}-${dateKey}-P${provisionalSuffix()}`;
      if (!findAdmissionConflict(workspace, candidate)) {
        return {
          ok: true,
          admissionNumber: candidate,
          prefix,
          dateKey,
          provisional: true,
        };
      }
    }
    return { ok: false, error: 'Could not create a unique provisional admission number.' };
  }
  let sequence = maxSequenceForDate(workspace, prefix, dateKey) + 1;
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const candidate = formatAdmissionNumber(prefix, dateKey, sequence);
    if (!findAdmissionConflict(workspace, candidate)) {
      return { ok: true, admissionNumber: candidate, prefix, dateKey, provisional: false };
    }
    sequence += 1;
  }
  return { ok: false, error: 'Could not create a unique admission number.' };
}

export type PlanGeneratedAdmissionResult =
  | {
      ok: true;
      admissionNumbers: string[];
      prefix: string;
      dateKey: string;
      provisional: boolean;
    }
  | { ok: false; error: string };

export function planGeneratedAdmissionNumbers(
  workspace: Workspace,
  schoolName: string,
  count: number,
  options: { date?: Date; provisional?: boolean } = {},
): PlanGeneratedAdmissionResult {
  if (count <= 0) {
    return {
      ok: true,
      admissionNumbers: [],
      prefix: schoolPrefixFromName(schoolName) ?? '',
      dateKey: localDateKey(options.date ?? new Date()),
      provisional: false,
    };
  }
  const prefix = schoolPrefixFromName(schoolName);
  if (!prefix) {
    return {
      ok: false,
      error: 'Configure the school name in Settings or below before generating admission numbers.',
    };
  }
  const dateKey = localDateKey(options.date ?? new Date());
  if (options.provisional) {
    const numbers: string[] = [];
    const used = new Set<string>();
    for (let index = 0; index < count; index += 1) {
      let candidate = '';
      for (let attempt = 0; attempt < 20; attempt += 1) {
        candidate = `${prefix}-${dateKey}-P${provisionalSuffix()}`;
        const key = normalizeAdmissionNumber(candidate);
        if (!used.has(key) && !findAdmissionConflict(workspace, candidate)) break;
        candidate = '';
      }
      if (!candidate) {
        return { ok: false, error: 'Could not create unique provisional admission numbers.' };
      }
      used.add(normalizeAdmissionNumber(candidate));
      numbers.push(candidate);
    }
    return { ok: true, admissionNumbers: numbers, prefix, dateKey, provisional: true };
  }
  let sequence = maxSequenceForDate(workspace, prefix, dateKey) + 1;
  const numbers: string[] = [];
  while (numbers.length < count) {
    const candidate = formatAdmissionNumber(prefix, dateKey, sequence);
    sequence += 1;
    if (findAdmissionConflict(workspace, candidate)) continue;
    numbers.push(candidate);
  }
  return { ok: true, admissionNumbers: numbers, prefix, dateKey, provisional: false };
}
