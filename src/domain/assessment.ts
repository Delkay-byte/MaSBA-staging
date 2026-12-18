import type {
  AssessmentScheme,
  ClassSummary,
  Learner,
  MarkEntry,
  OverallResult,
  Subject,
  SubjectResult,
  SubjectSummary,
  Workspace,
} from './types';
import { markKey } from './types';
import { mean, median, rankScores, roundScore } from './ranking';
import { subjectCountsForOverall, subjectsForCurrentCurriculum } from './owop';
import { hasAtMostDecimalPlaces } from '../../convex/lib/assessment';

export function schemeCaMax(scheme: AssessmentScheme): number {
  return scheme.components.filter((c) => c.kind === 'ca').reduce((sum, c) => sum + c.max, 0);
}

export function schemeExamRawMax(scheme: AssessmentScheme): number {
  return scheme.components.filter((c) => c.kind === 'exam').reduce((sum, c) => sum + c.max, 0);
}

export function schemeTotalMax(scheme: AssessmentScheme): number {
  return schemeCaMax(scheme) + scheme.examScaleMax;
}

export function schemeExamComponents(scheme: AssessmentScheme) {
  return scheme.components.filter((c) => c.kind === 'exam');
}

export interface MarkValidation {
  ok: boolean;
  message?: string;
}

/**
 * A blank mark is not a zero. Only an explicit numeric entry is validated.
 */
export function validateMarkValue(value: number | null, max: number, decimals = 2): MarkValidation {
  if (value === null) return { ok: true };
  if (!Number.isFinite(value)) return { ok: false, message: 'Enter a number.' };
  if (value < 0) return { ok: false, message: 'A mark cannot be negative.' };
  if (value > max) return { ok: false, message: `Maximum is ${max}.` };
  if (!hasAtMostDecimalPlaces(value, decimals)) {
    return { ok: false, message: `Use at most ${decimals} decimal places.` };
  }
  return { ok: true };
}

export function activeLearners(workspace: Workspace, classId: string): Learner[] {
  return workspace.learners
    .filter((learner) => learner.classId === classId && learner.status === 'active')
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export function subjectById(workspace: Workspace, subjectId: string): Subject | undefined {
  return workspace.subjects.find((subject) => subject.id === subjectId);
}

export function schemeById(workspace: Workspace, schemeId: string): AssessmentScheme | undefined {
  return workspace.schemes.find((scheme) => scheme.id === schemeId);
}

function markValue(
  workspace: Workspace,
  subjectId: string,
  learnerId: string,
  componentId: string,
) {
  const entry: MarkEntry | undefined = workspace.marks[markKey(subjectId, learnerId, componentId)];
  return entry?.value ?? null;
}

export function computeSubjectResults(workspace: Workspace, subjectId: string): SubjectResult[] {
  const subject = subjectById(workspace, subjectId);
  if (!subject) return [];
  const scheme = schemeById(workspace, subject.schemeId);
  if (!scheme) return [];

  const learners = activeLearners(workspace, subject.classId);
  const components = [...scheme.components].sort((a, b) => a.order - b.order);
  const caComponents = components.filter((c) => c.kind === 'ca');
  const examComponents = components.filter((c) => c.kind === 'exam');
  const examRawMax = schemeExamRawMax(scheme);
  const totalMax = schemeTotalMax(scheme);

  const results: SubjectResult[] = learners.map((learner) => {
    const componentValues: Record<string, number | null> = {};
    for (const component of components) {
      componentValues[component.id] = markValue(workspace, subjectId, learner.id, component.id);
    }

    const caValues = caComponents.map((c) => componentValues[c.id]);
    const presentCa = caValues.filter((v): v is number => v !== null);
    const caTotal = presentCa.length === 0 ? null : presentCa.reduce((sum, v) => sum + v, 0);

    const examRaw = examComponents.length === 1 ? componentValues[examComponents[0].id] : null;
    const examScaled =
      examRaw !== null && examRawMax > 0 ? (examRaw / examRawMax) * scheme.examScaleMax : null;

    const total =
      caTotal === null && examScaled === null ? null : (caTotal ?? 0) + (examScaled ?? 0);

    const missingComponentIds = components
      .filter((component) => componentValues[component.id] === null)
      .map((component) => component.id);

    const complete =
      caComponents.every((c) => componentValues[c.id] !== null) &&
      examComponents.length === 1 &&
      examRaw !== null;

    return {
      learnerId: learner.id,
      subjectId,
      componentValues,
      caTotal,
      examRaw,
      examScaled,
      total,
      totalMax,
      percentage: total === null || totalMax === 0 ? null : (total / totalMax) * 100,
      complete,
      missingComponentIds,
      provisionalPosition: null,
      finalPosition: null,
    };
  });

  const provisional = rankScores(
    results
      .filter((r): r is SubjectResult & { total: number } => r.total !== null)
      .map((r) => ({ id: r.learnerId, score: r.total })),
  );
  for (const result of results) {
    result.provisionalPosition = provisional.get(result.learnerId) ?? null;
  }

  const finalReady = results.length > 0 && results.every((r) => r.complete);
  if (finalReady) {
    const final = rankScores(results.map((r) => ({ id: r.learnerId, score: r.total ?? 0 })));
    for (const result of results) {
      result.finalPosition = final.get(result.learnerId) ?? null;
    }
  }

  return results;
}

export interface OverallComputation {
  results: OverallResult[];
  finalReady: boolean;
  includedSubjects: Subject[];
  /** Why overall positions are unavailable, or incomplete-results when provisional. */
  blockingReason:
    'no-learners' | 'no-subjects' | 'fewer-than-two-subjects' | 'incomplete-results' | null;
}

/** Legacy subjects predate the scope field and belong to the teacher. */
export function isAssignedToMe(subject: Subject): boolean {
  return subject.assignedToMe !== false;
}

export function subjectsForTeacher(workspace: Workspace, classId: string): Subject[] {
  return workspace.subjects.filter(
    (subject) => subject.classId === classId && isAssignedToMe(subject),
  );
}

/**
 * Overall positions need at least two required subjects. A single subject is a
 * subject result, never an overall class position.
 */
export const MIN_SUBJECTS_FOR_OVERALL = 2;

export function computeOverallResults(workspace: Workspace, classId: string): OverallComputation {
  const learners = activeLearners(workspace, classId);
  const cls = workspace.classes.find((item) => item.id === classId) ?? null;
  const subjects = workspace.subjects.filter(
    (subject) => subject.classId === classId && subjectCountsForOverall(cls, subject),
  );
  const rankable = subjects.length >= MIN_SUBJECTS_FOR_OVERALL;
  const policy =
    workspace.settings.rankingPolicy === 'sum_of_subject_totals'
      ? 'sum_of_subject_totals'
      : 'weighted_average';

  const perSubject = new Map<string, Map<string, SubjectResult>>();
  for (const subject of subjects) {
    perSubject.set(
      subject.id,
      new Map(computeSubjectResults(workspace, subject.id).map((r) => [r.learnerId, r])),
    );
  }

  const results: OverallResult[] = learners.map((learner) => {
    const subjectPercentages: Record<string, number | null> = {};
    const missingSubjectIds: string[] = [];
    const weighted: { value: number; weight: number }[] = [];
    let totalSum = 0;
    let totalCounted = 0;

    for (const subject of subjects) {
      const subjectResult = perSubject.get(subject.id)?.get(learner.id);
      const percentage = subjectResult?.percentage ?? null;
      subjectPercentages[subject.id] = percentage;
      if (!subjectResult?.complete || percentage === null) missingSubjectIds.push(subject.id);
      if (subjectResult?.complete && subjectResult.total !== null) {
        totalSum += subjectResult.total;
        totalCounted += 1;
      }
      if (percentage !== null) {
        const weight =
          workspace.settings.overallWeighting === 'custom'
            ? (workspace.settings.subjectWeights[subject.id] ?? 0)
            : 1;
        if (weight > 0) weighted.push({ value: percentage, weight });
      }
    }

    const weightSum = weighted.reduce((sum, item) => sum + item.weight, 0);
    const average =
      rankable && weightSum > 0
        ? weighted.reduce((sum, item) => sum + item.value * item.weight, 0) / weightSum
        : null;
    const total = rankable && totalCounted === subjects.length ? totalSum : null;

    return {
      learnerId: learner.id,
      subjectPercentages,
      average,
      total,
      complete: subjects.length > 0 && missingSubjectIds.length === 0,
      missingSubjectIds,
      provisionalPosition: null,
      finalPosition: null,
    };
  });

  const rankScore = (result: OverallResult): number | null =>
    policy === 'sum_of_subject_totals' ? (result.total ?? null) : result.average;

  const provisional = rankable
    ? rankScores(
        results
          .map((result) => ({ result, score: rankScore(result) }))
          .filter(
            (entry): entry is { result: OverallResult; score: number } => entry.score !== null,
          )
          .map((entry) => ({ id: entry.result.learnerId, score: entry.score })),
      )
    : new Map<string, number>();
  for (const result of results) {
    result.provisionalPosition = provisional.get(result.learnerId) ?? null;
  }

  const finalReady = rankable && results.length > 0 && results.every((r) => r.complete);
  if (finalReady) {
    const final = rankScores(
      results.map((result) => ({ id: result.learnerId, score: rankScore(result) ?? 0 })),
    );
    for (const result of results) {
      result.finalPosition = final.get(result.learnerId) ?? null;
    }
  }

  const blockingReason =
    subjects.length === 0
      ? 'no-subjects'
      : learners.length === 0
        ? 'no-learners'
        : !rankable
          ? 'fewer-than-two-subjects'
          : results.every((result) => result.complete)
            ? null
            : 'incomplete-results';

  return { results, finalReady, includedSubjects: subjects, blockingReason };
}

export function computeSubjectSummary(workspace: Workspace, subjectId: string): SubjectSummary {
  const results = computeSubjectResults(workspace, subjectId);
  const totals = results.map((r) => r.total).filter((value): value is number => value !== null);
  return {
    subjectId,
    average: mean(totals),
    median: median(totals),
    highest: totals.length ? Math.max(...totals) : null,
    lowest: totals.length ? Math.min(...totals) : null,
    completeCount: results.filter((r) => r.complete).length,
    learnerCount: results.length,
    completionRate: results.length ? results.filter((r) => r.complete).length / results.length : 0,
  };
}

export function computeClassSummary(workspace: Workspace, classId: string): ClassSummary {
  const learners = activeLearners(workspace, classId);
  const subjects = subjectsForCurrentCurriculum(workspace, classId);
  const overall = computeOverallResults(workspace, classId);
  // Only complete results are comparable. A partial total mixes entered marks
  // with blanks and must never lower the class average or pass rate.
  const averages = overall.results
    .filter((result) => result.complete)
    .map((result) => result.average)
    .filter((value): value is number => value !== null);
  const passThreshold = workspace.settings.passThreshold;
  return {
    learnerCount: learners.length,
    subjectCount: subjects.length,
    average: mean(averages),
    median: median(averages),
    highest: averages.length ? Math.max(...averages) : null,
    lowest: averages.length ? Math.min(...averages) : null,
    completeLearners: overall.results.filter((r) => r.complete).length,
    incompleteLearners: overall.results.filter((r) => !r.complete).length,
    passRate:
      passThreshold === null
        ? null
        : averages.length
          ? averages.filter((value) => value >= passThreshold).length / averages.length
          : null,
  };
}

export function scoreDistribution(
  scores: number[],
  buckets = [0, 20, 40, 50, 60, 70, 80, 90, 100],
): { label: string; count: number }[] {
  const result: { label: string; count: number }[] = [];
  for (let i = 0; i < buckets.length; i += 1) {
    const low = buckets[i];
    const high = buckets[i + 1];
    if (high === undefined) break;
    result.push({
      label: `${low}–${high}`,
      count: scores.filter((score) => score >= low && score < high).length,
    });
  }
  result.push({
    label: `${buckets[buckets.length - 1]}+`,
    count: scores.filter((score) => score >= buckets[buckets.length - 1]).length,
  });
  return result;
}

/** Count marks that are entered, blank and outstanding for a subject. */
export function subjectCompletion(workspace: Workspace, subjectId: string) {
  const subject = subjectById(workspace, subjectId);
  if (!subject) return { entered: 0, required: 0, outstanding: 0, rate: 0 };
  const scheme = schemeById(workspace, subject.schemeId);
  if (!scheme) return { entered: 0, required: 0, outstanding: 0, rate: 0 };
  const learners = activeLearners(workspace, subject.classId);
  const required = learners.length * scheme.components.length;
  let entered = 0;
  for (const learner of learners) {
    for (const component of scheme.components) {
      if (markValue(workspace, subjectId, learner.id, component.id) !== null) entered += 1;
    }
  }
  return {
    entered,
    required,
    outstanding: required - entered,
    rate: required === 0 ? 0 : entered / required,
  };
}

/** Compare an independently computed subject total against a persisted value. */
export function totalsAgree(a: number | null, b: number | null, tolerance = 1e-6): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return Math.abs(roundScore(a) - roundScore(b)) <= tolerance;
}
