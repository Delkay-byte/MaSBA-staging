import { useMemo } from 'react';
import { useWorkspaceState } from './WorkspaceContext';
import { activeLearners, computeOverallResults, computeSubjectResults } from '../domain/assessment';
import type { AcademicYear, ClassGroup, Subject, Term } from '../domain/types';

export interface ActiveContext {
  year: AcademicYear | null;
  term: Term | null;
  cls: ClassGroup | null;
  subjects: Subject[];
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
    const subjects = cls ? workspace.subjects.filter((s) => s.classId === cls.id) : [];
    const learners = cls ? activeLearners(workspace, cls.id) : [];
    const overall = cls ? computeOverallResults(workspace, cls.id) : null;
    return { year, term, cls, subjects, learners, overall };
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
