import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';

type Ctx = QueryCtx | MutationCtx;

export const SCORE_PRECISION = 6;
export const MIN_SUBJECTS_FOR_OVERALL = 2;

export function roundScore(value: number): number {
  const factor = 10 ** SCORE_PRECISION;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function rankScores(inputs: { id: string; score: number }[]): Map<string, number> {
  const positions = new Map<string, number>();
  const sorted = [...inputs]
    .map((item) => ({ ...item, score: roundScore(item.score) }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  let previousScore: number | null = null;
  let previousPosition = 0;
  sorted.forEach((item, index) => {
    const position =
      previousScore !== null && item.score === previousScore ? previousPosition : index + 1;
    positions.set(item.id, position);
    previousScore = item.score;
    previousPosition = position;
  });
  return positions;
}

export function validateMarkValue(value: number | null, max: number, decimals = 2): string | null {
  if (value === null) return null;
  if (!Number.isFinite(value)) return 'Enter a number.';
  if (value < 0) return 'A mark cannot be negative.';
  if (value > max) return `Maximum is ${max}.`;
  const factor = 10 ** decimals;
  if (Math.round(value * factor) !== value * factor) {
    return `Use at most ${decimals} decimal places.`;
  }
  return null;
}

export function schemeMaxima(components: Doc<'assessmentComponents'>[]) {
  const caMax = components
    .filter((component) => component.kind === 'ca')
    .reduce((sum, component) => sum + component.max, 0);
  const examComponents = components.filter((component) => component.kind === 'exam');
  const examRawMax = examComponents.reduce((sum, component) => sum + component.max, 0);
  return { caMax, examRawMax, examComponents };
}

export interface ComputedSubjectResult {
  learnerId: Id<'learners'>;
  subjectId: Id<'subjects'>;
  caTotal: number | null;
  examRaw: number | null;
  examScaled: number | null;
  total: number | null;
  totalMax: number;
  percentage: number | null;
  complete: boolean;
  missingComponentIds: string[];
  provisionalPosition: number | null;
  finalPosition: number | null;
}

export async function computeSubjectResults(
  ctx: Ctx,
  subject: Doc<'subjects'>,
): Promise<ComputedSubjectResult[]> {
  const scheme = await ctx.db.get(subject.schemeId);
  if (!scheme) return [];
  const components = (
    await ctx.db
      .query('assessmentComponents')
      .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
      .collect()
  ).sort((a, b) => a.order - b.order);
  const learners = (
    await ctx.db
      .query('learners')
      .withIndex('by_classId', (q) => q.eq('classId', subject.classId))
      .collect()
  ).filter((learner) => learner.status === 'active');
  const marks = await ctx.db
    .query('marks')
    .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
    .collect();
  const markByLearnerComponent = new Map<string, Doc<'marks'>>();
  for (const mark of marks) {
    markByLearnerComponent.set(`${mark.learnerId}:${mark.componentId}`, mark);
  }

  const { caMax, examRawMax, examComponents } = schemeMaxima(components);
  const totalMax = caMax + scheme.examScaleMax;
  const caComponents = components.filter((component) => component.kind === 'ca');
  const examComponent = examComponents.length === 1 ? examComponents[0] : null;

  const results: ComputedSubjectResult[] = learners.map((learner) => {
    const caValues = caComponents.map(
      (component) => markByLearnerComponent.get(`${learner._id}:${component._id}`)?.value ?? null,
    );
    const presentCa = caValues.filter((value): value is number => value !== null);
    const caTotal = presentCa.length ? presentCa.reduce((sum, value) => sum + value, 0) : null;
    const examRaw = examComponent
      ? (markByLearnerComponent.get(`${learner._id}:${examComponent._id}`)?.value ?? null)
      : null;
    const examScaled =
      examRaw !== null && examRawMax > 0 ? (examRaw / examRawMax) * scheme.examScaleMax : null;
    const total =
      caTotal === null && examScaled === null ? null : (caTotal ?? 0) + (examScaled ?? 0);
    const missingComponentIds = components
      .filter(
        (component) =>
          (markByLearnerComponent.get(`${learner._id}:${component._id}`)?.value ?? null) === null,
      )
      .map((component) => component._id);
    const complete =
      caComponents.every(
        (component) =>
          (markByLearnerComponent.get(`${learner._id}:${component._id}`)?.value ?? null) !== null,
      ) &&
      examComponent !== null &&
      examRaw !== null;

    return {
      learnerId: learner._id,
      subjectId: subject._id,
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
      .filter(
        (result): result is ComputedSubjectResult & { total: number } => result.total !== null,
      )
      .map((result) => ({ id: result.learnerId, score: result.total })),
  );
  for (const result of results) {
    result.provisionalPosition = provisional.get(result.learnerId) ?? null;
  }
  if (results.length > 0 && results.every((result) => result.complete)) {
    const final = rankScores(
      results.map((result) => ({ id: result.learnerId, score: result.total ?? 0 })),
    );
    for (const result of results) {
      result.finalPosition = final.get(result.learnerId) ?? null;
    }
  }
  return results;
}

export interface ComputedOverallResult {
  learnerId: Id<'learners'>;
  average: number | null;
  complete: boolean;
  missingSubjectIds: string[];
  provisionalPosition: number | null;
  finalPosition: number | null;
}

export interface OverallComputation {
  results: ComputedOverallResult[];
  finalReady: boolean;
  blockingReason:
    'no-learners' | 'no-subjects' | 'fewer-than-two-subjects' | 'incomplete-results' | null;
  subjectCount: number;
}

export async function computeOverallResults(
  ctx: Ctx,
  classId: Id<'classes'>,
): Promise<OverallComputation> {
  const learners = (
    await ctx.db
      .query('learners')
      .withIndex('by_classId', (q) => q.eq('classId', classId))
      .collect()
  ).filter((learner) => learner.status === 'active');
  const subjects = (
    await ctx.db
      .query('subjects')
      .withIndex('by_classId', (q) => q.eq('classId', classId))
      .collect()
  ).filter((subject) => subject.includeInOverall);

  const perSubject = new Map<string, Map<string, ComputedSubjectResult>>();
  for (const subject of subjects) {
    perSubject.set(
      subject._id,
      new Map(
        (await computeSubjectResults(ctx, subject)).map((result) => [result.learnerId, result]),
      ),
    );
  }

  const rankable = subjects.length >= MIN_SUBJECTS_FOR_OVERALL;
  const results: ComputedOverallResult[] = learners.map((learner) => {
    const missingSubjectIds: string[] = [];
    const percentages: number[] = [];
    for (const subject of subjects) {
      const subjectResult = perSubject.get(subject._id)?.get(learner._id);
      if (!subjectResult?.complete || subjectResult.percentage === null) {
        missingSubjectIds.push(subject._id);
      }
      if (subjectResult?.percentage !== null && subjectResult?.percentage !== undefined) {
        percentages.push(subjectResult.percentage);
      }
    }
    const average =
      rankable && percentages.length
        ? percentages.reduce((sum, value) => sum + value, 0) / percentages.length
        : null;
    return {
      learnerId: learner._id,
      average,
      complete: subjects.length > 0 && missingSubjectIds.length === 0,
      missingSubjectIds,
      provisionalPosition: null,
      finalPosition: null,
    };
  });

  if (rankable) {
    const provisional = rankScores(
      results
        .filter(
          (result): result is ComputedOverallResult & { average: number } =>
            result.average !== null,
        )
        .map((result) => ({ id: result.learnerId, score: result.average })),
    );
    for (const result of results) {
      result.provisionalPosition = provisional.get(result.learnerId) ?? null;
    }
  }

  const finalReady = rankable && results.length > 0 && results.every((result) => result.complete);
  if (finalReady) {
    const final = rankScores(
      results.map((result) => ({ id: result.learnerId, score: result.average ?? 0 })),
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

  return { results, finalReady, blockingReason, subjectCount: subjects.length };
}

/**
 * Authoritative recomputation. Every mark-changing mutation calls this and the
 * persisted results are what the frontend presents as final.
 */
export async function recomputeClassResults(
  ctx: MutationCtx,
  classId: Id<'classes'>,
): Promise<{ subjects: number; learners: number; overallFinalReady: boolean }> {
  const cls = await ctx.db.get(classId);
  const now = new Date().toISOString();
  const sourceRevision = cls?.revision ?? 0;

  const subjects = await ctx.db
    .query('subjects')
    .withIndex('by_classId', (q) => q.eq('classId', classId))
    .collect();
  for (const subject of subjects) {
    const rows = await ctx.db
      .query('subjectResults')
      .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
      .collect();
    for (const row of rows) await ctx.db.delete(row._id);
    const computed = await computeSubjectResults(ctx, subject);
    for (const result of computed) {
      await ctx.db.insert('subjectResults', {
        classId,
        subjectId: subject._id,
        learnerId: result.learnerId,
        caTotal: result.caTotal,
        examRaw: result.examRaw,
        examScaled: result.examScaled,
        total: result.total,
        totalMax: result.totalMax,
        percentage: result.percentage,
        complete: result.complete,
        missingComponentIds: result.missingComponentIds,
        provisionalPosition: result.provisionalPosition,
        finalPosition: result.finalPosition,
        computedAt: now,
        sourceRevision,
      });
    }
  }

  const oldOverall = await ctx.db
    .query('overallResults')
    .withIndex('by_classId', (q) => q.eq('classId', classId))
    .collect();
  for (const row of oldOverall) await ctx.db.delete(row._id);
  const overall = await computeOverallResults(ctx, classId);
  for (const result of overall.results) {
    await ctx.db.insert('overallResults', {
      classId,
      learnerId: result.learnerId,
      average: result.average,
      complete: result.complete,
      missingSubjectIds: result.missingSubjectIds,
      provisionalPosition: result.provisionalPosition,
      finalPosition: result.finalPosition,
      blockingReason: overall.blockingReason,
      computedAt: now,
      sourceRevision,
    });
  }

  return {
    subjects: subjects.length,
    learners: overall.results.length,
    overallFinalReady: overall.finalReady,
  };
}
