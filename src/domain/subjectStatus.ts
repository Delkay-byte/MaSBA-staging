import type { Finalization, Workspace } from './types';

/**
 * One authoritative vocabulary for subject progress and submission state.
 *
 * The backend stores draft/reviewed/submitted/finalized submission rows plus
 * finalization records. This module turns those signals into the states shown
 * on every page. A class teacher sees a submitted subject as "Awaiting review";
 * the submitting teacher sees the same canonical state as "Submitted".
 */
export type SubjectLifecycleState =
  | 'not_started'
  | 'marks_in_progress'
  | 'marks_complete'
  | 'submitted'
  | 'awaiting_review'
  | 'finalized'
  | 'needs_correction';

export type BackendSubmissionState = 'draft' | 'reviewed' | 'submitted' | 'finalized' | 'rejected';

export type DisplayRole = 'class_teacher' | 'subject_teacher' | 'viewer';

export interface SubjectStatusSignals {
  requiredMarks: number;
  enteredMarks: number;
  learnerCount: number;
  completeLearners: number;
  componentCount: number;
  submissionState?: BackendSubmissionState | null;
  finalized?: boolean;
  reopened?: boolean;
  outstandingCorrections?: number;
}

export const SUBJECT_STATE_LABELS: Record<SubjectLifecycleState, string> = {
  not_started: 'Not started',
  marks_in_progress: 'Marks in progress',
  marks_complete: 'Marks complete',
  submitted: 'Submitted',
  awaiting_review: 'Awaiting review',
  finalized: 'Finalized',
  needs_correction: 'Needs correction',
};

export const SUBJECT_STATE_DESCRIPTIONS: Record<SubjectLifecycleState, string> = {
  not_started: 'No marks have been entered for this subject yet.',
  marks_in_progress: 'Some marks are entered. Remaining marks are still outstanding.',
  marks_complete: 'All required marks are entered. The subject has not been submitted yet.',
  submitted: 'The subject has been submitted and is waiting for Class Teacher review.',
  awaiting_review: 'The subject has been submitted and is waiting for Class Teacher review.',
  finalized: 'The subject results are finalized. No further action is needed.',
  needs_correction: 'Results were reopened or returned for correction.',
};

function marksAreComplete(signals: SubjectStatusSignals): boolean {
  if (signals.learnerCount > 0 && signals.componentCount > 0) {
    return (
      signals.completeLearners >= signals.learnerCount &&
      signals.enteredMarks >= signals.requiredMarks &&
      signals.requiredMarks > 0
    );
  }
  return signals.requiredMarks > 0 && signals.enteredMarks >= signals.requiredMarks;
}

/** Derives the canonical lifecycle state from marks and backend submission data. */
export function deriveSubjectState(signals: SubjectStatusSignals): SubjectLifecycleState {
  if (signals.finalized || signals.submissionState === 'finalized') return 'finalized';
  if (signals.submissionState === 'rejected' || signals.reopened) return 'needs_correction';
  const complete = marksAreComplete(signals);
  if (signals.submissionState === 'submitted') return 'submitted';
  if (!complete) return signals.enteredMarks > 0 ? 'marks_in_progress' : 'not_started';
  return 'marks_complete';
}

/**
 * The Class Teacher's view of a submitted subject is "Awaiting review". The
 * Subject Teacher's view of the same state is "Submitted". This is a label, not
 * a second source of truth.
 */
export function displaySubjectState(
  state: SubjectLifecycleState,
  role: DisplayRole,
): SubjectLifecycleState {
  if (state === 'submitted' && role === 'class_teacher') return 'awaiting_review';
  return state;
}

export function subjectStateLabel(
  state: SubjectLifecycleState,
  role: DisplayRole = 'class_teacher',
): string {
  return SUBJECT_STATE_LABELS[displaySubjectState(state, role)];
}

export function subjectStateDescription(
  state: SubjectLifecycleState,
  role: DisplayRole = 'class_teacher',
): string {
  return SUBJECT_STATE_DESCRIPTIONS[displaySubjectState(state, role)];
}

export type StatusTone = 'default' | 'blue' | 'success' | 'warning' | 'danger';

export function subjectStateTone(state: SubjectLifecycleState): StatusTone {
  switch (state) {
    case 'not_started':
      return 'default';
    case 'marks_in_progress':
      return 'warning';
    case 'marks_complete':
      return 'blue';
    case 'submitted':
    case 'awaiting_review':
      return 'warning';
    case 'finalized':
      return 'success';
    case 'needs_correction':
      return 'danger';
  }
}

export function isSubmittedOrFinalized(state: SubjectLifecycleState): boolean {
  return state === 'submitted' || state === 'awaiting_review' || state === 'finalized';
}

export function finalizationKey(subjectId: string): string {
  return `final_subject_${subjectId}`;
}

export function overallFinalizationKey(classId: string): string {
  return `final_overall_${classId}`;
}

export function activeSubjectFinalization(
  workspace: Workspace,
  subjectId: string,
): Finalization | null {
  const direct = workspace.finalizations[finalizationKey(subjectId)];
  if (direct && !direct.reopenedAt) return direct;
  return (
    Object.values(workspace.finalizations).find(
      (row) => row.scope === 'subject' && row.subjectId === subjectId && !row.reopenedAt,
    ) ?? null
  );
}

export function reopenedSubjectFinalization(
  workspace: Workspace,
  subjectId: string,
): Finalization | null {
  const direct = workspace.finalizations[finalizationKey(subjectId)];
  if (direct?.reopenedAt) return direct;
  return (
    Object.values(workspace.finalizations).find(
      (row) => row.scope === 'subject' && row.subjectId === subjectId && Boolean(row.reopenedAt),
    ) ?? null
  );
}

export function activeOverallFinalization(
  workspace: Workspace,
  classId: string,
): Finalization | null {
  const direct = workspace.finalizations[overallFinalizationKey(classId)];
  if (direct && !direct.reopenedAt) return direct;
  return (
    Object.values(workspace.finalizations).find(
      (row) => row.scope === 'overall' && row.classId === classId && !row.reopenedAt,
    ) ?? null
  );
}

export interface OverallGateSubject {
  id: string;
  name: string;
  includeInOverall: boolean;
  state: SubjectLifecycleState;
}

export interface OverallPerformanceGate {
  available: boolean;
  waitingFor: string[];
  requiredCount: number;
  readyCount: number;
  reason: 'ready' | 'waiting-for-subjects' | 'fewer-than-two-subjects' | 'no-required-subjects';
}

/**
 * Overall class performance opens only after every required subject has been
 * submitted (or finalized). In local-only mode there is no submission step, so
 * complete marks are the equivalent gate.
 */
export function overallPerformanceGate(
  subjects: OverallGateSubject[],
  options: { shared: boolean },
): OverallPerformanceGate {
  const required = subjects.filter((subject) => subject.includeInOverall);
  const ready = required.filter((subject) =>
    options.shared
      ? isSubmittedOrFinalized(subject.state)
      : subject.state === 'marks_complete' ||
        subject.state === 'submitted' ||
        subject.state === 'awaiting_review' ||
        subject.state === 'finalized',
  );
  const waitingFor = required
    .filter((subject) => !ready.some((item) => item.id === subject.id))
    .map((subject) => subject.name);
  if (required.length === 0) {
    return {
      available: false,
      waitingFor,
      requiredCount: 0,
      readyCount: 0,
      reason: 'no-required-subjects',
    };
  }
  if (required.length < 2) {
    return {
      available: false,
      waitingFor,
      requiredCount: required.length,
      readyCount: ready.length,
      reason: 'fewer-than-two-subjects',
    };
  }
  if (waitingFor.length > 0) {
    return {
      available: false,
      waitingFor,
      requiredCount: required.length,
      readyCount: ready.length,
      reason: 'waiting-for-subjects',
    };
  }
  return {
    available: true,
    waitingFor: [],
    requiredCount: required.length,
    readyCount: ready.length,
    reason: 'ready',
  };
}

export function overallGateMessage(gate: OverallPerformanceGate): string {
  if (gate.available) return 'All required subjects have submitted results.';
  if (gate.reason === 'no-required-subjects') {
    return 'No subjects are configured to count towards overall class performance.';
  }
  if (gate.reason === 'fewer-than-two-subjects') {
    return 'Overall class positions need at least two required subjects. Subject positions remain available.';
  }
  return `Overall class performance will be available when all ${gate.requiredCount} required subjects have submitted results. Waiting for: ${gate.waitingFor.join(', ')}.`;
}
