/** School curriculum policy for OUR WORLD OUR PEOPLE. No historical data is deleted. */
import type { ClassGroup, Subject, Workspace } from './types';

export type OwopPolicy = 'excluded' | 'optional' | 'included';

export function isNurseryOrKg(level: string | undefined): boolean {
  const normalized = (level ?? '').trim().toLowerCase();
  return normalized === 'nursery' || normalized === 'kg' || normalized.startsWith('kg ');
}

export function isBasicOneToNine(level: string | undefined): boolean {
  return Boolean((level ?? '').trim().match(/\bbasic\s*([1-9])(?!\d)/i));
}

/** Basic 1-9 never assess OWOP. Nursery/KG require an explicit opt-in. */
export function owopPolicy(level: string, owopEnabled?: boolean): OwopPolicy {
  if (isBasicOneToNine(level)) return 'excluded';
  if (isNurseryOrKg(level)) return owopEnabled === true ? 'included' : 'excluded';
  return owopEnabled === true ? 'included' : 'excluded';
}

export function isOwopSubjectName(value: string): boolean {
  const name = value.trim().toUpperCase();
  return name === 'OWOP' || name.includes('OUR WORLD OUR PEOPLE');
}

/** Returns a user-facing reason when OWOP cannot be created for this class. */
export function owopCreationError(level: string | undefined, subjectName: string): string | null {
  if (!isOwopSubjectName(subjectName)) return null;
  if (isBasicOneToNine(level)) return 'Our World Our People (OWOP) is not assessed in Basic 1-9.';
  return null;
}

export function isOwopSubject(subject: Pick<Subject, 'name'>): boolean {
  return isOwopSubjectName(subject.name);
}

/** OWOP participates in overall results only when the current class policy allows it. */
export function subjectCountsForOverall(
  cls: Pick<ClassGroup, 'level' | 'owopEnabled'> | null | undefined,
  subject: Pick<Subject, 'name' | 'includeInOverall'>,
): boolean {
  if (!subject.includeInOverall) return false;
  if (!isOwopSubject(subject)) return true;
  return owopPolicy(cls?.level ?? '', cls?.owopEnabled) !== 'excluded';
}

/** Subjects currently assessed in the class. Historical records stay stored untouched. */
export function subjectsForCurrentCurriculum(workspace: Workspace, classId: string): Subject[] {
  const cls = workspace.classes.find((item) => item.id === classId) ?? null;
  const policy = owopPolicy(cls?.level ?? '', cls?.owopEnabled);
  return workspace.subjects.filter(
    (subject) => subject.classId === classId && !(policy === 'excluded' && isOwopSubject(subject)),
  );
}

/**
 * Existing Basic 1-9 OWOP subjects are kept as historical records but cannot
 * contribute to overall results. Existing marks are untouched.
 */
export function normalizeOwopInOverall(level: string, subject: Subject): Subject {
  if (isBasicOneToNine(level) && isOwopSubject(subject) && subject.includeInOverall) {
    return { ...subject, includeInOverall: false };
  }
  return subject;
}
