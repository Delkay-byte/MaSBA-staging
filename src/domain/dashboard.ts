import type { ClassProgress } from '../cloud/collabGateway';
import type { Subject, Workspace } from './types';
import { computeSubjectResults, subjectCompletion } from './assessment';
import { subjectsForCurrentCurriculum } from './owop';
import {
  activeSubjectFinalization,
  deriveSubjectState,
  displaySubjectState,
  overallPerformanceGate,
  reopenedSubjectFinalization,
  subjectStateLabel,
  subjectStateTone,
  type DisplayRole,
  type OverallPerformanceGate,
  type StatusTone,
  type SubjectLifecycleState,
} from './subjectStatus';

export type DashboardRole = DisplayRole;

export interface SubjectOverview {
  subject: Subject;
  teacherNames: string[];
  /** True when this teacher is personally responsible for entering/submitting results. */
  personal: boolean;
  /** True for a Class Teacher viewing a subject assigned to another teacher. */
  assignedToOthers: boolean;
  /** True when shared school records (and the submission workflow) are in use. */
  shared: boolean;
  requiredMarks: number;
  enteredMarks: number;
  outstandingMarks: number;
  completionRate: number;
  learnerCount: number;
  componentCount: number;
  completeLearners: number;
  state: SubjectLifecycleState;
  displayState: SubjectLifecycleState;
  statusLabel: string;
  statusDescription: string;
  tone: StatusTone;
  finalized: boolean;
  submittedAt: string | null;
  submittedByName: string | null;
  canEdit: boolean;
  /** Direct next action label for this teacher, or null when nothing is actionable. */
  nextAction:
    | 'enter_marks'
    | 'upload_workbook'
    | 'submit_subject'
    | 'review_subject'
    | 'correct_marks'
    | null;
  nextActionLabel: string | null;
}

export interface SubjectOverviewInput {
  workspace: Workspace;
  classId: string;
  role: DashboardRole;
  progress: ClassProgress | null;
  currentUserId: string | null;
  /** False for read-only viewers or a revoked permission. */
  canEditSubject?: (subject: Subject) => boolean;
  /** True when cloud/shared records are available. */
  shared: boolean;
}

export interface DashboardAction {
  id: string;
  title: string;
  sub: string;
  to: string;
  tone: 'warning' | 'blue' | 'danger';
  kind:
    | 'enter_marks'
    | 'upload_workbook'
    | 'submit_subject'
    | 'review_subject'
    | 'correct_marks'
    | 'conflict';
  subjectId?: string;
  subjectClientId?: string;
}

function assignedTeachers(subject: Subject, progress: ClassProgress | null) {
  return (
    progress?.subjects
      .find((row) => row.clientId === subject.id)
      ?.teachers.filter((teacher) => teacher.canEnterMarks) ?? []
  );
}

export function buildSubjectOverviews(input: SubjectOverviewInput): SubjectOverview[] {
  const { workspace, classId, role, progress, currentUserId, shared } = input;
  const subjects = subjectsForCurrentCurriculum(workspace, classId);
  const progressByClientId = new Map(
    (progress?.subjects ?? []).map((row) => [row.clientId, row] as const),
  );
  return subjects.map((subject) => {
    const completion = subjectCompletion(workspace, subject.id);
    const results = computeSubjectResults(workspace, subject.id);
    const progressSubject = progressByClientId.get(subject.id) ?? null;
    const scheme = workspace.schemes.find((item) => item.id === subject.schemeId);
    const componentCount = scheme?.components.length ?? progressSubject?.componentCount ?? 0;
    const learnerCount = Math.max(results.length, progressSubject?.learnerCount ?? 0);
    const completeLearners = results.filter((result) => result.complete).length;
    const learners = results.length || learnerCount;
    const finalizedByWorkspace = Boolean(activeSubjectFinalization(workspace, subject.id));
    const reopened = Boolean(reopenedSubjectFinalization(workspace, subject.id));
    const finalized = progressSubject?.finalized ?? finalizedByWorkspace;
    const state = deriveSubjectState({
      requiredMarks: completion.required,
      enteredMarks: completion.entered,
      learnerCount: learners,
      completeLearners,
      componentCount,
      submissionState: progressSubject?.state ?? null,
      finalized,
      reopened,
      outstandingCorrections: progressSubject?.outstandingCorrections ?? 0,
    });
    const displayState = displaySubjectState(state, role);
    const teachers = assignedTeachers(subject, progress);
    const teacherNames = teachers.map((teacher) => teacher.name);
    const assignedToCurrentUser = Boolean(
      currentUserId && teachers.some((teacher) => teacher.userId === currentUserId),
    );
    const localMode = !shared;
    let personal: boolean;
    if (role === 'class_teacher') {
      personal = localMode
        ? subject.assignedToMe !== false
        : teachers.length === 0 || assignedToCurrentUser;
    } else if (role === 'subject_teacher') {
      personal = localMode
        ? subject.assignedToMe !== false
        : progress
          ? assignedToCurrentUser
          : subject.assignedToMe !== false;
    } else {
      personal = false;
    }
    const assignedToOthers = role === 'class_teacher' && !localMode && !personal;
    const canEdit =
      role === 'class_teacher'
        ? (input.canEditSubject?.(subject) ?? true)
        : role === 'subject_teacher'
          ? personal && (input.canEditSubject?.(subject) ?? subject.assignedToMe !== false)
          : false;

    let nextAction: SubjectOverview['nextAction'] = null;
    if (
      role !== 'viewer' &&
      canEdit &&
      (personal || (assignedToOthers && (state === 'submitted' || state === 'marks_complete')))
    ) {
      if (state === 'not_started' || state === 'marks_in_progress') {
        nextAction = personal ? 'enter_marks' : null;
      } else if (state === 'marks_complete' && (personal || assignedToOthers) && shared) {
        nextAction = 'submit_subject';
      } else if (state === 'submitted' && role === 'class_teacher' && shared) {
        nextAction = 'review_subject';
      } else if (state === 'needs_correction' && personal) {
        nextAction = 'correct_marks';
      }
    }
    const nextActionLabel =
      nextAction === 'enter_marks'
        ? 'Enter marks'
        : nextAction === 'submit_subject'
          ? 'Submit subject'
          : nextAction === 'review_subject'
            ? 'Review results'
            : nextAction === 'correct_marks'
              ? 'Correct marks'
              : nextAction === 'upload_workbook'
                ? 'Upload workbook'
                : null;

    return {
      subject,
      teacherNames: teacherNames.length ? teacherNames : localMode ? ['You'] : [],
      personal,
      assignedToOthers,
      shared,
      requiredMarks: completion.required,
      enteredMarks: completion.entered,
      outstandingMarks: completion.outstanding,
      completionRate: completion.rate,
      learnerCount: learners,
      componentCount,
      completeLearners,
      state,
      displayState,
      statusLabel: subjectStateLabel(state, role),
      statusDescription:
        state === 'marks_complete' && role === 'class_teacher'
          ? 'All required marks are entered. The subject has not been submitted yet.'
          : '',
      tone: subjectStateTone(displayState),
      finalized,
      submittedAt: progressSubject?.submittedAt ?? null,
      submittedByName: progressSubject?.submittedByName ?? null,
      canEdit,
      nextAction,
      nextActionLabel,
    };
  });
}

export function subjectOverviewsFromClassProgress(
  workspace: Workspace,
  classId: string,
  role: DashboardRole,
  progress: ClassProgress | null,
  currentUserId: string | null,
  options: { canEditSubject?: (subject: Subject) => boolean; shared: boolean },
): SubjectOverview[] {
  return buildSubjectOverviews({
    workspace,
    classId,
    role,
    progress,
    currentUserId,
    canEditSubject: options.canEditSubject,
    shared: options.shared,
  });
}

export function buildDashboardActions(input: {
  overviews: SubjectOverview[];
  role: DashboardRole;
  conflictCount?: number;
  /** Whole-class conflicts are only actionable for a Class Teacher or an editor. */
  canResolveConflicts?: boolean;
  /** Local-only mode has no submission workflow. */
  shared?: boolean;
}): DashboardAction[] {
  const { overviews, role } = input;
  const shared = input.shared ?? overviews.some((item) => item.shared);
  if (role === 'viewer') return [];
  const actions: DashboardAction[] = [];
  for (const item of overviews) {
    if (item.state === 'finalized') continue;
    const id = item.subject.id;
    if (role === 'class_teacher') {
      if (item.personal) {
        if (item.state === 'not_started' || item.state === 'marks_in_progress') {
          actions.push({
            id: `enter:${id}`,
            title: `Enter marks for ${item.subject.name}`,
            sub:
              item.outstandingMarks > 0
                ? `${item.outstandingMarks} mark${item.outstandingMarks === 1 ? '' : 's'} still needed. ${item.enteredMarks} of ${item.requiredMarks} entered.`
                : 'Results are not complete yet.',
            to: `/marks?subject=${encodeURIComponent(item.subject.id)}`,
            tone: 'warning',
            kind: 'enter_marks',
            subjectId: item.subject.id,
            subjectClientId: item.subject.id,
          });
        } else if (item.state === 'marks_complete' && shared) {
          actions.push({
            id: `submit:${id}`,
            title: `Submit ${item.subject.name}`,
            sub: 'All marks are entered. Submit the subject for review.',
            to: `/marks?subject=${encodeURIComponent(item.subject.id)}`,
            tone: 'blue',
            kind: 'submit_subject',
            subjectId: item.subject.id,
            subjectClientId: item.subject.id,
          });
        } else if (item.state === 'submitted' && shared) {
          actions.push({
            id: `review:${id}`,
            title: `Review and finalize ${item.subject.name}`,
            sub: item.submittedByName
              ? `Submitted by ${item.submittedByName}. Review the submission and finalize the results.`
              : 'Marks are complete and submitted. Review the submission and finalize the results.',
            to: '/results',
            tone: 'blue',
            kind: 'review_subject',
            subjectId: item.subject.id,
            subjectClientId: item.subject.id,
          });
        } else if (item.state === 'needs_correction') {
          actions.push({
            id: `correct:${id}`,
            title: `Correct ${item.subject.name}`,
            sub: 'Results were reopened or returned for correction.',
            to: `/marks?subject=${encodeURIComponent(item.subject.id)}`,
            tone: 'danger',
            kind: 'correct_marks',
            subjectId: item.subject.id,
            subjectClientId: item.subject.id,
          });
        }
      } else if (item.assignedToOthers) {
        if (item.state === 'not_started' || item.state === 'marks_in_progress') {
          const teacher = item.teacherNames.length
            ? item.teacherNames.join(', ')
            : 'the assigned teacher';
          actions.push({
            id: `waiting:${id}`,
            title: `Results for ${item.subject.name} are still needed`,
            sub: `Waiting for ${teacher}. You can upload the prepared workbook on their behalf if needed.`,
            to: '/subjects',
            tone: 'warning',
            kind: 'upload_workbook',
            subjectId: item.subject.id,
            subjectClientId: item.subject.id,
          });
        } else if (item.state === 'marks_complete' && shared) {
          const teacher = item.teacherNames.length
            ? item.teacherNames.join(', ')
            : 'the assigned teacher';
          actions.push({
            id: `submit-behalf:${id}`,
            title: `Submit ${item.subject.name}`,
            sub: `All marks are entered. Submit this subject on behalf of ${teacher} if you uploaded their workbook.`,
            to: '/subjects',
            tone: 'blue',
            kind: 'submit_subject',
            subjectId: item.subject.id,
            subjectClientId: item.subject.id,
          });
        } else if (item.state === 'submitted' && shared) {
          actions.push({
            id: `review:${id}`,
            title: `Review and finalize ${item.subject.name}`,
            sub: item.submittedByName
              ? `Submitted by ${item.submittedByName}. Awaiting Class Teacher review.`
              : 'Results were submitted by the assigned teacher. Awaiting Class Teacher review.',
            to: '/results',
            tone: 'blue',
            kind: 'review_subject',
            subjectId: item.subject.id,
            subjectClientId: item.subject.id,
          });
        } else if (item.state === 'needs_correction') {
          actions.push({
            id: `correct:${id}`,
            title: `Correct ${item.subject.name}`,
            sub: 'The subject was returned for correction.',
            to: '/results',
            tone: 'danger',
            kind: 'correct_marks',
            subjectId: item.subject.id,
            subjectClientId: item.subject.id,
          });
        }
      }
    } else if (role === 'subject_teacher' && item.personal) {
      if (item.state === 'not_started' || item.state === 'marks_in_progress') {
        actions.push({
          id: `enter:${id}`,
          title: `Enter marks for ${item.subject.name}`,
          sub:
            item.outstandingMarks > 0
              ? `${item.outstandingMarks} mark${item.outstandingMarks === 1 ? '' : 's'} still needed. ${item.enteredMarks} of ${item.requiredMarks} entered.`
              : 'Results are not complete yet.',
          to: `/marks?subject=${encodeURIComponent(item.subject.id)}`,
          tone: 'warning',
          kind: 'enter_marks',
          subjectId: item.subject.id,
          subjectClientId: item.subject.id,
        });
      } else if (item.state === 'marks_complete' && shared) {
        actions.push({
          id: `submit:${id}`,
          title: `Submit ${item.subject.name}`,
          sub: 'All marks are entered. Submit the subject when you are ready.',
          to: `/marks?subject=${encodeURIComponent(item.subject.id)}`,
          tone: 'blue',
          kind: 'submit_subject',
          subjectId: item.subject.id,
          subjectClientId: item.subject.id,
        });
      } else if (item.state === 'needs_correction') {
        actions.push({
          id: `correct:${id}`,
          title: `Correct ${item.subject.name}`,
          sub: 'The subject was returned for correction.',
          to: `/marks?subject=${encodeURIComponent(item.subject.id)}`,
          tone: 'danger',
          kind: 'correct_marks',
          subjectId: item.subject.id,
          subjectClientId: item.subject.id,
        });
      }
    }
  }
  if ((input.conflictCount ?? 0) > 0 && input.canResolveConflicts !== false) {
    actions.push({
      id: 'conflict',
      title: `Resolve ${input.conflictCount} sync conflict${input.conflictCount === 1 ? '' : 's'}`,
      sub: 'A queued change conflicts with school records. Open Settings to compare and choose.',
      to: '/settings',
      tone: 'danger',
      kind: 'conflict',
    });
  }
  return actions;
}

export function overallGateForOverviews(
  overviews: SubjectOverview[],
  options: { shared: boolean },
): OverallPerformanceGate {
  return overallPerformanceGate(
    overviews.map((item) => ({
      id: item.subject.id,
      name: item.subject.name,
      includeInOverall: item.subject.includeInOverall,
      state: item.state,
    })),
    options,
  );
}

export function countSubmittedSubjects(overviews: SubjectOverview[]): {
  required: number;
  submitted: number;
  finalized: number;
  readyForReports: boolean;
  waitingForSubmission: string[];
} {
  const required = overviews.filter((item) => item.subject.includeInOverall);
  const submitted = required.filter(
    (item) =>
      item.state === 'submitted' || item.state === 'awaiting_review' || item.state === 'finalized',
  );
  const finalized = required.filter((item) => item.state === 'finalized');
  return {
    required: required.length,
    submitted: submitted.length,
    finalized: finalized.length,
    readyForReports: required.length > 0 && finalized.length === required.length,
    waitingForSubmission: required
      .filter(
        (item) =>
          item.state !== 'submitted' &&
          item.state !== 'awaiting_review' &&
          item.state !== 'finalized',
      )
      .map((item) => item.subject.name),
  };
}
