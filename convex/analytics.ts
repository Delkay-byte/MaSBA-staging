import { v } from 'convex/values';
import { query } from './_generated/server';
import { assertClassPermission, assertLearnerAccess, getViewer } from './lib/authz';
import type { QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';

const BUCKETS = [0, 20, 40, 50, 60, 70, 80, 90, 100];

function mean(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function distribution(values: number[]) {
  const rows = [];
  for (let index = 0; index < BUCKETS.length; index += 1) {
    const low = BUCKETS[index];
    const high = BUCKETS[index + 1];
    if (high === undefined) {
      rows.push({ label: `${low}+`, count: values.filter((value) => value >= low).length });
    } else {
      rows.push({
        label: `${low}–${high}`,
        count: values.filter((value) => value >= low && value < high).length,
      });
    }
  }
  return rows;
}

function numbers(values: (number | null)[]): number[] {
  return values.filter((value): value is number => value !== null && Number.isFinite(value));
}

async function settingsFor(ctx: QueryCtx, userId: Id<'users'>) {
  const settings = await ctx.db
    .query('teacherSettings')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .unique();
  return {
    passThreshold: settings?.passThreshold ?? null,
    strengthThreshold: settings?.strengthThreshold ?? 70,
    supportThreshold: settings?.supportThreshold ?? 40,
    targetThreshold: settings?.targetThreshold ?? 60,
  };
}

async function classData(ctx: QueryCtx, classId: Id<'classes'>) {
  const learners = (
    await ctx.db
      .query('learners')
      .withIndex('by_classId', (q) => q.eq('classId', classId))
      .collect()
  ).filter((learner) => learner.status === 'active');
  const subjects = await ctx.db
    .query('subjects')
    .withIndex('by_classId', (q) => q.eq('classId', classId))
    .collect();
  const overall = await ctx.db
    .query('overallResults')
    .withIndex('by_classId', (q) => q.eq('classId', classId))
    .collect();
  const subjectResults = new Map<string, Doc<'subjectResults'>[]>();
  for (const subject of subjects) {
    subjectResults.set(
      subject._id,
      await ctx.db
        .query('subjectResults')
        .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
        .collect(),
    );
  }
  const learnerById = new Map(learners.map((learner) => [learner._id, learner]));
  const overallByLearner = new Map(overall.map((row) => [row.learnerId, row]));
  return { learners, subjects, overall, subjectResults, learnerById, overallByLearner };
}

function groupSummary(
  learnerIds: Id<'learners'>[],
  overallByLearner: Map<Id<'learners'>, Doc<'overallResults'>>,
  supportThreshold: number,
) {
  const rows = learnerIds
    .map((id) => overallByLearner.get(id))
    .filter(Boolean) as Doc<'overallResults'>[];
  const averages = numbers(rows.map((row) => row.average));
  return {
    count: learnerIds.length,
    withResults: averages.length,
    average: mean(averages),
    median: median(averages),
    highest: averages.length ? Math.max(...averages) : null,
    lowest: averages.length ? Math.min(...averages) : null,
    complete: rows.filter((row) => row.complete).length,
    completionRate: learnerIds.length
      ? rows.filter((row) => row.complete).length / learnerIds.length
      : 0,
    needingSupport: averages.filter((value) => value < supportThreshold).length,
    distribution: distribution(averages),
  };
}

export const genderAnalysis = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const settings = await settingsFor(ctx, user._id);
    const data = await classData(ctx, args.classId);
    const boys = data.learners
      .filter((learner) => learner.gender === 'boy')
      .map((learner) => learner._id);
    const girls = data.learners
      .filter((learner) => learner.gender === 'girl')
      .map((learner) => learner._id);
    const unspecified = data.learners
      .filter((learner) => learner.gender === 'unspecified')
      .map((learner) => learner._id);

    const subjectComparisons = data.subjects.map((subject) => {
      const rows = data.subjectResults.get(subject._id) ?? [];
      const byGender = (gender: 'boy' | 'girl') =>
        numbers(
          rows
            .filter((row) => data.learnerById.get(row.learnerId)?.gender === gender)
            .map((row) => row.percentage),
        );
      const boyValues = byGender('boy');
      const girlValues = byGender('girl');
      return {
        subjectId: subject._id,
        subjectName: subject.name,
        boys: { count: boyValues.length, average: mean(boyValues) },
        girls: { count: girlValues.length, average: mean(girlValues) },
        unspecifiedCount: rows.filter(
          (row) => data.learnerById.get(row.learnerId)?.gender === 'unspecified',
        ).length,
      };
    });

    const masterIds = new Set(data.learners.map((learner) => learner.masterId));
    const snapshots = (await ctx.db.query('performanceSnapshots').collect()).filter(
      (snapshot) => masterIds.has(snapshot.masterId) && snapshot.average !== null,
    );
    const terms = await ctx.db.query('terms').collect();
    const termName = new Map(terms.map((term) => [term._id, term.name]));
    const byTerm = new Map<string, { boys: number[]; girls: number[] }>();
    for (const snapshot of snapshots) {
      const entry = byTerm.get(snapshot.termId) ?? { boys: [], girls: [] };
      if (snapshot.gender === 'boy') entry.boys.push(snapshot.average!);
      if (snapshot.gender === 'girl') entry.girls.push(snapshot.average!);
      byTerm.set(snapshot.termId, entry);
    }
    const termComparison = [...byTerm.entries()].map(([termId, values]) => ({
      termId,
      termName: termName.get(termId as Id<'terms'>) ?? 'Term',
      boysAverage: mean(values.boys),
      girlsAverage: mean(values.girls),
      boysCount: values.boys.length,
      girlsCount: values.girls.length,
    }));

    return {
      boys: groupSummary(boys, data.overallByLearner, settings.supportThreshold),
      girls: groupSummary(girls, data.overallByLearner, settings.supportThreshold),
      unspecified: {
        count: unspecified.length,
        note: 'Not included in the boys-versus-girls comparison.',
      },
      subjectComparisons,
      termComparison:
        termComparison.length >= 2
          ? termComparison
          : { insufficient: true, reason: 'At least two terms with results are needed.' },
      thresholds: { support: settings.supportThreshold },
      note: 'Descriptive differences only. Gender does not determine ability and no causal claim is made.',
    };
  },
});

export const learnerProfile = query({
  args: { classId: v.id('classes'), learnerId: v.id('learners') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertLearnerAccess(ctx, user._id, args.learnerId, 'view');
    const settings = await settingsFor(ctx, user._id);
    const learner = await ctx.db.get(args.learnerId);
    if (!learner || learner.classId !== args.classId) throw new Error('Learner not found.');
    const subjects = await ctx.db
      .query('subjects')
      .withIndex('by_classId', (q) => q.eq('classId', args.classId))
      .collect();
    const overall = (
      await ctx.db
        .query('overallResults')
        .withIndex('by_learnerId', (q) => q.eq('learnerId', learner._id))
        .collect()
    ).find((row) => row.classId === args.classId);

    const subjectRows = [];
    for (const subject of subjects) {
      const rows = await ctx.db
        .query('subjectResults')
        .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
        .collect();
      const row = rows.find((result) => result.learnerId === learner._id);
      const allPercentages = numbers(rows.map((result) => result.percentage));
      const classAverage = mean(allPercentages);
      const percentage = row?.percentage ?? null;
      const classification =
        percentage === null
          ? 'incomplete'
          : percentage >= settings.strengthThreshold
            ? 'strength'
            : percentage <= settings.supportThreshold
              ? 'support'
              : 'developing';
      subjectRows.push({
        subjectId: subject._id,
        subjectName: subject.name,
        percentage,
        total: row?.total ?? null,
        position: row?.finalPosition ?? row?.provisionalPosition ?? null,
        classAverage,
        differenceFromClass:
          percentage !== null && classAverage !== null ? percentage - classAverage : null,
        classification,
        missingComponents: row?.missingComponentIds.length ?? 0,
        reason:
          percentage === null
            ? 'No comparable result yet.'
            : classification === 'strength'
              ? `${percentage.toFixed(1)}% is at or above the strength threshold (${settings.strengthThreshold}%).`
              : classification === 'support'
                ? `${percentage.toFixed(1)}% is at or below the support threshold (${settings.supportThreshold}%).`
                : `${percentage.toFixed(1)}% is between the support and strength thresholds.`,
      });
    }

    const snapshots = (
      await ctx.db
        .query('performanceSnapshots')
        .withIndex('by_masterId', (q) => q.eq('masterId', learner.masterId))
        .collect()
    ).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
    const previous = snapshots.filter((snapshot) => snapshot.classId !== args.classId).at(-1);
    const observations = await ctx.db
      .query('observations')
      .withIndex('by_learnerId', (q) => q.eq('learnerId', learner._id))
      .collect();
    const interventions = await ctx.db
      .query('interventions')
      .withIndex('by_classId_learnerId', (q) =>
        q.eq('classId', args.classId).eq('learnerId', learner._id),
      )
      .collect();

    return {
      learner,
      overall: overall ?? null,
      overallPositionAvailable:
        overall?.finalPosition !== null && overall?.finalPosition !== undefined,
      subjects: subjectRows.sort((a, b) => (b.percentage ?? -1) - (a.percentage ?? -1)),
      strengths: subjectRows.filter((row) => row.classification === 'strength'),
      support: subjectRows.filter((row) => row.classification === 'support'),
      missingMarks: subjectRows.reduce((sum, row) => sum + row.missingComponents, 0),
      history:
        snapshots.length >= 2
          ? snapshots
          : { insufficient: true, reason: 'At least two term snapshots are needed.' },
      previousTerm: previous ?? null,
      changeFromPrevious:
        previous &&
        overall?.average !== null &&
        overall?.average !== undefined &&
        previous.average !== null
          ? overall.average - previous.average
          : null,
      observations,
      interventions,
      thresholds: settings,
      note: 'Classifications use configured thresholds and this class’s results. They are not permanent labels.',
    };
  },
});

export const classSubjectAnalysis = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const settings = await settingsFor(ctx, user._id);
    const data = await classData(ctx, args.classId);
    const subjects = data.subjects.map((subject) => {
      const rows = data.subjectResults.get(subject._id) ?? [];
      const percentages = numbers(rows.map((row) => row.percentage));
      const completePercentages = numbers(
        rows.filter((row) => row.complete).map((row) => row.percentage),
      );
      return {
        subjectId: subject._id,
        subjectName: subject.name,
        learnerCount: rows.length,
        completeCount: rows.filter((row) => row.complete).length,
        completionRate: rows.length ? rows.filter((row) => row.complete).length / rows.length : 0,
        average: mean(completePercentages),
        median: median(completePercentages),
        highest: percentages.length ? Math.max(...percentages) : null,
        lowest: percentages.length ? Math.min(...percentages) : null,
        needingSupport: completePercentages.filter((value) => value <= settings.supportThreshold)
          .length,
        excelling: completePercentages.filter((value) => value >= settings.strengthThreshold)
          .length,
        distribution: distribution(completePercentages),
      };
    });
    const ranked = subjects.filter((subject) => subject.average !== null);
    return {
      subjects,
      strongest: ranked.length
        ? [...ranked].sort((a, b) => (b.average ?? 0) - (a.average ?? 0))[0]
        : null,
      weakest: ranked.length
        ? [...ranked].sort((a, b) => (a.average ?? 0) - (b.average ?? 0))[0]
        : null,
      thresholds: settings,
      note: 'Averages use complete, valid results and normalise each subject to 100.',
    };
  },
});

export const performanceTrends = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const data = await classData(ctx, args.classId);
    const masterIds = new Set(data.learners.map((learner) => learner.masterId));
    const snapshots = (await ctx.db.query('performanceSnapshots').collect())
      .filter((snapshot) => masterIds.has(snapshot.masterId))
      .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
    if (snapshots.length < 2) {
      return {
        insufficient: true,
        reason: 'At least two term snapshots are needed. Finalize a term to create one.',
      };
    }
    const byMaster = new Map<string, Doc<'performanceSnapshots'>[]>();
    for (const snapshot of snapshots) {
      const rows = byMaster.get(snapshot.masterId) ?? [];
      rows.push(snapshot);
      byMaster.set(snapshot.masterId, rows);
    }
    const rows = [];
    for (const [masterId, series] of byMaster) {
      const first = series[0];
      const last = series[series.length - 1];
      if (first.average === null || last.average === null) continue;
      const learner = data.learners.find((item) => item.masterId === masterId);
      rows.push({
        masterId,
        learnerName: learner?.fullName ?? 'Learner',
        firstAverage: first.average,
        lastAverage: last.average,
        scoreChange: last.average - first.average,
        firstPosition: first.overallPosition,
        lastPosition: last.overallPosition,
        positionChange:
          first.overallPosition !== null && last.overallPosition !== null
            ? first.overallPosition - last.overallPosition
            : null,
        subjectChanges: Object.keys(last.subjectPercentages).map((subjectId) => ({
          subjectId,
          change:
            first.subjectPercentages[subjectId] !== null &&
            first.subjectPercentages[subjectId] !== undefined &&
            last.subjectPercentages[subjectId] !== null &&
            last.subjectPercentages[subjectId] !== undefined
              ? last.subjectPercentages[subjectId]! - first.subjectPercentages[subjectId]!
              : null,
        })),
      });
    }
    return {
      insufficient: rows.length === 0,
      reason: rows.length === 0 ? 'No learner has two comparable snapshots.' : null,
      improving: rows
        .filter((row) => row.scoreChange > 0)
        .sort((a, b) => b.scoreChange - a.scoreChange),
      declining: rows
        .filter((row) => row.scoreChange < 0)
        .sort((a, b) => a.scoreChange - b.scoreChange),
      note: 'Improvement uses actual score changes, not class position alone.',
    };
  },
});

export const atRiskLearners = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const settings = await settingsFor(ctx, user._id);
    const data = await classData(ctx, args.classId);
    const acknowledgements = await ctx.db
      .query('riskAcknowledgements')
      .withIndex('by_classId_learnerId_indicatorKey', (q) => q.eq('classId', args.classId))
      .collect();
    const masterIds = new Set(data.learners.map((learner) => learner.masterId));
    const snapshots = (await ctx.db.query('performanceSnapshots').collect()).filter((snapshot) =>
      masterIds.has(snapshot.masterId),
    );
    const rows = [];
    for (const learner of data.learners) {
      const overall = data.overallByLearner.get(learner._id);
      const indicators: { key: string; label: string; evidence: string }[] = [];
      if (
        overall?.average !== null &&
        overall?.average !== undefined &&
        overall.average < settings.supportThreshold
      ) {
        indicators.push({
          key: 'overall-below-support',
          label: 'Overall average below support threshold',
          evidence: `${overall.average.toFixed(1)}% is below ${settings.supportThreshold}%.`,
        });
      }
      const subjectSupport = [];
      for (const subject of data.subjects) {
        const row = (data.subjectResults.get(subject._id) ?? []).find(
          (result) => result.learnerId === learner._id,
        );
        if (
          row?.percentage !== null &&
          row?.percentage !== undefined &&
          row.percentage <= settings.supportThreshold
        ) {
          subjectSupport.push(`${subject.name}: ${row.percentage.toFixed(1)}%`);
        }
      }
      if (subjectSupport.length >= 2) {
        indicators.push({
          key: 'multiple-subjects-support',
          label: 'Multiple subjects need support',
          evidence: subjectSupport.join('; '),
        });
      }
      const missing = data.subjects.reduce((sum, subject) => {
        const row = (data.subjectResults.get(subject._id) ?? []).find(
          (result) => result.learnerId === learner._id,
        );
        return sum + (row?.missingComponentIds.length ?? 0);
      }, 0);
      if (missing > 0) {
        indicators.push({
          key: 'missing-assessments',
          label: 'Missing assessment marks',
          evidence: `${missing} mark(s) outstanding.`,
        });
      }
      const series = snapshots
        .filter((snapshot) => snapshot.masterId === learner.masterId && snapshot.average !== null)
        .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
      if (series.length >= 2) {
        const change = series[series.length - 1].average! - series[series.length - 2].average!;
        if (change < -5) {
          indicators.push({
            key: 'declining-performance',
            label: 'Declining across terms',
            evidence: `${change.toFixed(1)} points from the previous snapshot.`,
          });
        }
      }
      if (indicators.length) {
        rows.push({
          learnerId: learner._id,
          learnerName: learner.fullName,
          average: overall?.average ?? null,
          indicators: indicators.map((indicator) => {
            const ack = acknowledgements.find(
              (row) => row.learnerId === learner._id && row.indicatorKey === indicator.key,
            );
            return { ...indicator, acknowledgement: ack?.status ?? 'open', note: ack?.note ?? '' };
          }),
        });
      }
    }
    return {
      learners: rows.sort((a, b) => b.indicators.length - a.indicators.length),
      thresholds: settings,
      note: 'Rule-based indicators with evidence. They are not diagnoses of any learning difficulty.',
    };
  },
});

export const assessmentQuality = query({
  args: { classId: v.id('classes') },
  handler: async (ctx, args) => {
    const user = await getViewer(ctx);
    await assertClassPermission(ctx, user._id, args.classId, 'view');
    const settings = await settingsFor(ctx, user._id);
    const data = await classData(ctx, args.classId);
    const subjects = [];
    for (const subject of data.subjects) {
      const rows = data.subjectResults.get(subject._id) ?? [];
      const complete = rows.filter((row) => row.complete);
      const percentages = numbers(complete.map((row) => row.percentage));
      const scheme = await ctx.db.get(subject.schemeId);
      const components = scheme
        ? await ctx.db
            .query('assessmentComponents')
            .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
            .collect()
        : [];
      const marks = await ctx.db
        .query('marks')
        .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
        .collect();
      const componentAnalysis = components.map((component) => {
        const values = numbers(
          marks.filter((mark) => mark.componentId === component._id).map((mark) => mark.value),
        );
        const percentagesForComponent = values.map((value) => (value / component.max) * 100);
        return {
          componentId: component._id,
          name: component.name,
          kind: component.kind,
          max: component.max,
          entered: values.length,
          averagePercentage: mean(percentagesForComponent),
        };
      });
      const caValues = numbers(complete.map((row) => row.caTotal));
      const examValues = numbers(complete.map((row) => row.examScaled));
      const average = mean(percentages);
      subjects.push({
        subjectId: subject._id,
        subjectName: subject.name,
        learnerCount: rows.length,
        completeCount: complete.length,
        completionRate: rows.length ? complete.length / rows.length : 0,
        average,
        median: median(percentages),
        distribution: distribution(percentages),
        belowThreshold: percentages.length
          ? percentages.filter((value) => value <= settings.supportThreshold).length /
            percentages.length
          : null,
        achievingTarget: percentages.length
          ? percentages.filter((value) => value >= settings.targetThreshold).length /
            percentages.length
          : null,
        caAverage: mean(caValues),
        examAverage: mean(examValues),
        caExamDifference:
          mean(caValues) !== null && mean(examValues) !== null
            ? mean(caValues)! - mean(examValues)!
            : null,
        unusuallyDifficult:
          average !== null && percentages.length >= 3 && average < settings.supportThreshold,
        componentAnalysis,
      });
    }
    return {
      subjects,
      thresholds: settings,
      questionLevelAvailable: false,
      note: 'Question-level analysis is not available because individual question marks are not captured.',
    };
  },
});
