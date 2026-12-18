/** Shared curriculum policy for OUR WORLD OUR PEOPLE (OWOP). */
import type { Doc } from '../_generated/dataModel';

export type OwopPolicy = 'excluded' | 'optional' | 'included';

export function isNurseryOrKg(level: string | undefined): boolean {
  const normalized = (level ?? '').trim().toLowerCase();
  return normalized === 'nursery' || normalized === 'kg' || normalized.startsWith('kg ');
}

export function isBasicOneToNine(level: string | undefined): boolean {
  return Boolean((level ?? '').trim().match(/\bbasic\s*([1-9])(?!\d)/i));
}

export function isOwopSubjectName(name: string): boolean {
  const normalized = name.trim().toUpperCase();
  return normalized === 'OWOP' || normalized.includes('OUR WORLD OUR PEOPLE');
}

/** Basic 1-9 never assess OWOP. Nursery/KG require an explicit class opt-in. */
export function owopPolicy(level: string | undefined, owopEnabled?: boolean): OwopPolicy {
  if (isBasicOneToNine(level)) return 'excluded';
  if (isNurseryOrKg(level)) return owopEnabled === true ? 'included' : 'excluded';
  return owopEnabled === true ? 'included' : 'excluded';
}

/** A subject contributes to overall totals only when the current class policy allows it. */
export function subjectCountsForOverall(
  cls: Pick<Doc<'classes'>, 'level' | 'owopEnabled'> | null,
  subject: Pick<Doc<'subjects'>, 'name' | 'includeInOverall'>,
): boolean {
  if (!subject.includeInOverall) return false;
  if (!isOwopSubjectName(subject.name)) return true;
  return owopPolicy(cls?.level, cls?.owopEnabled) !== 'excluded';
}

/** Applicable subjects for overall results, preserving stored historical rows untouched. */
export function subjectsForOverall<T extends Pick<Doc<'subjects'>, 'name' | 'includeInOverall'>>(
  cls: Pick<Doc<'classes'>, 'level' | 'owopEnabled'> | null,
  subjects: T[],
): T[] {
  return subjects.filter((subject) => subjectCountsForOverall(cls, subject));
}
