import { useMemo } from 'react';
import { activeLearners, computeOverallResults, computeSubjectResults } from '../domain/assessment';
import { subjectsForCurrentCurriculum } from '../domain/owop';
import type { AcademicYear, ClassGroup, Subject, Term } from '../domain/types';
import { useWorkspaceState } from './hooks';
export interface ActiveContext {
  year: AcademicYear | null;
  term: Term | null;
  cls: ClassGroup | null;
  /** Current assessed subjects (OWOP excluded by curriculum policy). */
  subjects: Subject[];
  /** All stored subjects including historical rows, for explicit admin views. */
  allSubjects: Subject[];
  learners: ReturnType<typeof activeLearners>;
  overall: ReturnType<typeof computeOverallResults> | null;
}
export function useActiveContext(): ActiveContext {
  const { workspace } = useWorkspaceState();
  return useMemo(() => {
    const cls =
      workspace.classes.find((c) => c.id === workspace.settings.activeClassId) ??
      workspace.classes[0] ??
      null;
    const term = cls
      ? (workspace.terms.find((t) => t.id === cls.termId) ?? null)
      : (workspace.terms.find((t) => t.id === workspace.settings.activeTermId) ?? null);
    const year = term
      ? (workspace.academicYears.find((y) => y.id === term.academicYearId) ?? null)
      : (workspace.academicYears.find((y) => y.id === workspace.settings.activeAcademicYearId) ??
        null);
    const allSubjects = cls ? workspace.subjects.filter((s) => s.classId === cls.id) : [];
    const subjects = cls ? subjectsForCurrentCurriculum(workspace, cls.id) : [];
    const learners = cls ? activeLearners(workspace, cls.id) : [];
    const overall = cls ? computeOverallResults(workspace, cls.id) : null;
    return { year, term, cls, subjects, allSubjects, learners, overall };
  }, [workspace]);
}
export function useSubjectResults(subjectId: string | null) {
  const { workspace } = useWorkspaceState();
  return useMemo(
    () => (subjectId ? computeSubjectResults(workspace, subjectId) : []),
    [workspace, subjectId],
  );
}
export function contextLabel(context: ActiveContext): string {
  return [context.year?.name, context.term?.name, context.cls?.name].filter(Boolean).join(' · ');
}
