import type { Id } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import { appError } from './authz';
import { nowIso } from './defaults';

export const ADMISSION_NUMBER_MAX_LENGTH = 40;
const ADMISSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/;

/** Trims and collapses internal whitespace without changing readable content. */
export function cleanAdmissionNumber(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Case-insensitive comparison key used for school-wide uniqueness. */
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

export function validateAdmissionPrefix(prefix: string): string | null {
  const cleaned = prefix.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,8}$/.test(cleaned)) {
    return 'The school prefix must be 2 to 8 letters or numbers.';
  }
  return null;
}

export function validateDateKey(dateKey: string): string | null {
  if (!/^\d{8}$/.test(dateKey)) return 'The generation date key is invalid.';
  return null;
}

export async function assertAdmissionNumberAvailable(
  ctx: MutationCtx,
  input: {
    ownerUserId: Id<'users'>;
    normalizedValue: string;
    masterId: string;
    displayValue?: string;
    learnerId?: Id<'learners'>;
  },
): Promise<void> {
  const rows = await ctx.db
    .query('admissionNumbers')
    .withIndex('by_ownerUserId_normalizedValue', (q) =>
      q.eq('ownerUserId', input.ownerUserId).eq('normalizedValue', input.normalizedValue),
    )
    .collect();
  const conflict = rows.find(
    (row) => row.learnerId !== input.learnerId && row.masterId !== input.masterId,
  );
  if (conflict) {
    appError(
      'DUPLICATE',
      `Admission number ${input.displayValue ?? conflict.admissionNumber} is already used by another learner in this school.`,
    );
  }
}

export async function syncLearnerAdmissionNumber(
  ctx: MutationCtx,
  input: {
    ownerUserId: Id<'users'>;
    classId: Id<'classes'>;
    learnerId: Id<'learners'>;
    masterId: string;
    admissionNumber: string | undefined;
  },
): Promise<void> {
  const existingRows = await ctx.db
    .query('admissionNumbers')
    .withIndex('by_learnerId', (q) => q.eq('learnerId', input.learnerId))
    .collect();
  if (!input.admissionNumber) {
    for (const row of existingRows) await ctx.db.delete(row._id);
    return;
  }
  const formatIssue = validateAdmissionNumberFormat(input.admissionNumber);
  if (formatIssue) appError('VALIDATION', formatIssue);
  const cleaned = cleanAdmissionNumber(input.admissionNumber);
  const normalizedValue = normalizeAdmissionNumber(cleaned);
  await assertAdmissionNumberAvailable(ctx, {
    ownerUserId: input.ownerUserId,
    normalizedValue,
    masterId: input.masterId,
    displayValue: cleaned,
    learnerId: input.learnerId,
  });
  const now = nowIso();
  const [first, ...extra] = existingRows;
  if (first) {
    await ctx.db.patch(first._id, {
      ownerUserId: input.ownerUserId,
      classId: input.classId,
      masterId: input.masterId,
      admissionNumber: cleaned,
      normalizedValue,
      updatedAt: now,
    });
    for (const row of extra) await ctx.db.delete(row._id);
  } else {
    await ctx.db.insert('admissionNumbers', {
      ownerUserId: input.ownerUserId,
      classId: input.classId,
      learnerId: input.learnerId,
      masterId: input.masterId,
      admissionNumber: cleaned,
      normalizedValue,
      createdAt: now,
      updatedAt: now,
    });
  }
}

export async function deleteLearnerAdmissionRows(
  ctx: MutationCtx,
  learnerId: Id<'learners'>,
): Promise<void> {
  for (const row of await ctx.db
    .query('admissionNumbers')
    .withIndex('by_learnerId', (q) => q.eq('learnerId', learnerId))
    .collect()) {
    await ctx.db.delete(row._id);
  }
}
