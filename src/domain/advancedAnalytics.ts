import type { Learner, Subject, Workspace } from './types';
import {
  activeLearners,
  computeOverallResults,
  computeSubjectResults,
  subjectById,
} from './assessment';
import { mean, median } from './ranking';

function numbers(values: (number | null | undefined)[]): number[] {
  return values.filter(
    (value): value is number => value !== null && value !== undefined && Number.isFinite(value),
  );
}

function distribution(values: number[]): { label: string; count: number }[] {
  const buckets = [0, 20, 40, 50, 60, 70, 80, 90, 100];
  const rows = [];
  for (let index = 0; index < buckets.length; index += 1) {
    const low = buckets[index];
    const high = buckets[index + 1];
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

function learnerMasterId(learner: Learner): string {
  return learner.masterId ?? learner.id;
}

function classLearners(workspace: Workspace, classId: string): Learner[] {
  return activeLearners(workspace, classId);
}

export interface GroupSummary {
  count: number;
  withResults: number;
  average: number | null;
  median: number | null;
  highest: number | null;
  lowest: number | null;
  complete: number;
  completionRate: number;
  needingSupport: number;
  distribution: { label: string; count: number }[];
}

function groupSummary(
  learners: Learner[],
  overallByLearner: Map<string, { average: number | null; complete: boolean }>,
  supportThreshold: number,
): GroupSummary {
  // Only complete overall results are comparable. A partial total mixes
  // entered marks with blanks and must never be read as a real average.
  const rows = learners
    .map((learner) => overallByLearner.get(learner.id))
    .filter((row): row is { average: number | null; complete: boolean } => Boolean(row?.complete));
  const averages = numbers(rows.map((row) => row.average));
  return {
    count: learners.length,
    withResults: averages.length,
    average: mean(averages),
    median: median(averages),
    highest: averages.length ? Math.max(...averages) : null,
    lowest: averages.length ? Math.min(...averages) : null,
    complete: rows.filter((row) => row.complete).length,
    completionRate: learners.length
      ? rows.filter((row) => row.complete).length / learners.length
      : 0,
    needingSupport: averages.filter((value) => value <= supportThreshold).length,
    distribution: distribution(averages),
  };
}

export function genderAnalysis(workspace: Workspace, classId: string) {
  const learners = classLearners(workspace, classId);
  const overall = computeOverallResults(workspace, classId);
  const overallByLearner = new Map(
    overall.results.map((result) => [
      result.learnerId,
      { average: result.average, complete: result.complete },
    ]),
  );
  const subjects = workspace.subjects.filter((subject) => subject.classId === classId);
  const supportThreshold = workspace.settings.supportThreshold;
  const boys = learners.filter((learner) => learner.gender === 'boy');
  const girls = learners.filter((learner) => learner.gender === 'girl');
  const unspecified = learners.filter(
    (learner) => !learner.gender || learner.gender === 'unspecified',
  );

  const subjectComparisons = subjects.map((subject) => {
    const rows = computeSubjectResults(workspace, subject.id);
    const byGender = (gender: 'boy' | 'girl') => {
      const ids = new Set(learners.filter((learner) => learner.gender === gender).map((l) => l.id));
      return numbers(rows.filter((row) => ids.has(row.learnerId)).map((row) => row.percentage));
    };
    const boyValues = byGender('boy');
    const girlValues = byGender('girl');
    return {
      subjectId: subject.id,
      subjectName: subject.name,
      boys: { count: boyValues.length, average: mean(boyValues) },
      girls: { count: girlValues.length, average: mean(girlValues) },
      unspecifiedCount: rows.filter((row) => {
        const learner = learners.find((item) => item.id === row.learnerId);
        return !learner?.gender || learner.gender === 'unspecified';
      }).length,
    };
  });

  // Historical comparison: real class results grouped by term. No inference.
  const terms = workspace.terms;
  const termRows = workspace.classes
    .map((cls) => {
      const term = terms.find((item) => item.id === cls.termId);
      const classOverall = computeOverallResults(workspace, cls.id);
      const termLearners = classLearners(workspace, cls.id);
      const genderStats = (gender: Learner['gender']) => {
        const ids = new Set(
          termLearners.filter((learner) => learner.gender === gender).map((l) => l.id),
        );
        const values = numbers(
          classOverall.results
            .filter((result) => ids.has(result.learnerId) && result.complete)
            .map((result) => result.average),
        );
        return { average: mean(values), count: values.length };
      };
      const boysStats = genderStats('boy');
      const girlsStats = genderStats('girl');
      return {
        termId: cls.termId,
        termName: term?.name ?? 'Term',
        className: cls.name,
        boysAverage: boysStats.average,
        boysCount: boysStats.count,
        girlsAverage: girlsStats.average,
        girlsCount: girlsStats.count,
      };
    })
    .filter((row) => row.boysAverage !== null || row.girlsAverage !== null);
  const termComparison =
    new Set(termRows.map((row) => row.termId)).size >= 2
      ? termRows
      : { insufficient: true as const, reason: 'At least two terms with results are needed.' };

  return {
    boys: groupSummary(boys, overallByLearner, supportThreshold),
    girls: groupSummary(girls, overallByLearner, supportThreshold),
    unspecified: {
      count: unspecified.length,
      learners: unspecified.map((learner) => ({ id: learner.id, fullName: learner.fullName })),
      note: 'Not included in the boys-versus-girls comparison. Still included in whole-class results. Set Boy or Girl on the Learners page to correct these records.',
    },
    subjectComparisons,
    termComparison,
    thresholds: { support: supportThreshold },
    note: 'Descriptive differences only. Gender does not determine ability and no causal claim is made.',
  };
}

export interface SubjectProfileRow {
  subjectId: string;
  subjectName: string;
  percentage: number | null;
  total: number | null;
  position: number | null;
  classAverage: number | null;
  differenceFromClass: number | null;
  classification: 'strength' | 'developing' | 'support' | 'incomplete';
  missingComponents: number;
  reason: string;
}

export function learnerProfile(workspace: Workspace, classId: string, learnerId: string) {
  const learner = workspace.learners.find((item) => item.id === learnerId);
  if (!learner) return null;
  const overall = computeOverallResults(workspace, classId).results.find(
    (result) => result.learnerId === learnerId,
  );
  const subjects = workspace.subjects.filter((subject) => subject.classId === classId);
  const rows: SubjectProfileRow[] = subjects.map((subject) => {
    const results = computeSubjectResults(workspace, subject.id);
    const row = results.find((result) => result.learnerId === learnerId);
    const classAverage = mean(
      numbers(results.filter((result) => result.complete).map((result) => result.percentage)),
    );
    const percentage = row?.percentage ?? null;
    const complete = row?.complete ?? false;
    const classification =
      !complete || percentage === null
        ? 'incomplete'
        : percentage >= workspace.settings.strengthThreshold
          ? 'strength'
          : percentage <= workspace.settings.supportThreshold
            ? 'support'
            : 'developing';
    return {
      subjectId: subject.id,
      subjectName: subject.name,
      percentage,
      total: row?.total ?? null,
      position: row?.finalPosition ?? row?.provisionalPosition ?? null,
      classAverage,
      differenceFromClass:
        percentage !== null && complete && classAverage !== null ? percentage - classAverage : null,
      classification,
      missingComponents: row?.missingComponentIds.length ?? 0,
      reason:
        percentage === null
          ? 'No comparable result yet.'
          : !complete
            ? 'This subject has missing components. No judgement is made until it is complete.'
            : classification === 'strength'
              ? `${percentage.toFixed(1)}% is at or above the strength threshold (${workspace.settings.strengthThreshold}%).`
              : classification === 'support'
                ? `${percentage.toFixed(1)}% is at or below the support threshold (${workspace.settings.supportThreshold}%).`
                : `${percentage.toFixed(1)}% is between the support and strength thresholds.`,
    };
  });

  const history = workspace.classes
    .map((cls) => {
      const term = workspace.terms.find((item) => item.id === cls.termId);
      const match = workspace.learners.find(
        (item) => item.classId === cls.id && learnerMasterId(item) === learnerMasterId(learner),
      );
      if (!match) return null;
      const classOverall = computeOverallResults(workspace, cls.id);
      const result = classOverall.results.find((item) => item.learnerId === match.id);
      if (!result || result.average === null) return null;
      return {
        classId: cls.id,
        className: cls.name,
        termId: cls.termId,
        termName: term?.name ?? 'Term',
        sequence: term?.sequence ?? 0,
        average: result.average,
        position: result.finalPosition ?? result.provisionalPosition,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .sort((a, b) => a.sequence - b.sequence || a.className.localeCompare(b.className));
  const currentIndex = history.findIndex((row) => row.classId === classId);
  const previous = currentIndex > 0 ? history[currentIndex - 1] : null;

  return {
    learner,
    overall: overall ?? null,
    overallPositionAvailable:
      overall?.finalPosition !== null && overall?.finalPosition !== undefined,
    subjects: rows.sort((a, b) => (b.percentage ?? -1) - (a.percentage ?? -1)),
    strengths: rows.filter((row) => row.classification === 'strength'),
    support: rows.filter((row) => row.classification === 'support'),
    missingMarks: rows.reduce((sum, row) => sum + row.missingComponents, 0),
    history:
      history.length >= 2
        ? history
        : { insufficient: true as const, reason: 'At least two terms with results are needed.' },
    previousTerm: previous,
    changeFromPrevious:
      previous && overall?.average !== null && overall?.average !== undefined
        ? overall.average - previous.average
        : null,
    observations: workspace.observations.filter((row) => row.learnerId === learnerId),
    interventions: workspace.interventions.filter((row) => row.learnerId === learnerId),
    thresholds: {
      strength: workspace.settings.strengthThreshold,
      support: workspace.settings.supportThreshold,
      target: workspace.settings.targetThreshold,
    },
    note: 'Classifications use configured thresholds and this class’s results. They are not permanent labels.',
  };
}

export function classSubjectAnalysis(workspace: Workspace, classId: string) {
  const subjects = workspace.subjects.filter((subject) => subject.classId === classId);
  const rows = subjects.map((subject) => {
    const results = computeSubjectResults(workspace, subject.id);
    const complete = results.filter((result) => result.complete);
    const percentages = numbers(complete.map((result) => result.percentage));
    return {
      subjectId: subject.id,
      subjectName: subject.name,
      learnerCount: results.length,
      completeCount: complete.length,
      completionRate: results.length ? complete.length / results.length : 0,
      average: mean(percentages),
      median: median(percentages),
      highest: percentages.length ? Math.max(...percentages) : null,
      lowest: percentages.length ? Math.min(...percentages) : null,
      needingSupport: percentages.filter((value) => value <= workspace.settings.supportThreshold)
        .length,
      excelling: percentages.filter((value) => value >= workspace.settings.strengthThreshold)
        .length,
      distribution: distribution(percentages),
    };
  });
  const ranked = rows.filter((row) => row.average !== null);
  return {
    subjects: rows,
    strongest: ranked.length
      ? [...ranked].sort((a, b) => (b.average ?? 0) - (a.average ?? 0))[0]
      : null,
    weakest: ranked.length
      ? [...ranked].sort((a, b) => (a.average ?? 0) - (b.average ?? 0))[0]
      : null,
    note: 'Averages use complete, valid results and normalise each subject to 100.',
  };
}

export function performanceTrends(workspace: Workspace, classId: string) {
  const classes = [...workspace.classes].sort((a, b) => {
    const termA = workspace.terms.find((term) => term.id === a.termId);
    const termB = workspace.terms.find((term) => term.id === b.termId);
    return (
      (termA?.sequence ?? 0) - (termB?.sequence ?? 0) || a.createdAt.localeCompare(b.createdAt)
    );
  });
  const classResults = new Map(
    classes.map((cls) => [cls.id, computeOverallResults(workspace, cls.id)]),
  );
  const learners = classLearners(workspace, classId);
  const rows = [];
  for (const learner of learners) {
    const master = learnerMasterId(learner);
    const series = [];
    for (const cls of classes) {
      const match = workspace.learners.find(
        (item) => item.classId === cls.id && learnerMasterId(item) === master,
      );
      if (!match) continue;
      const result = classResults.get(cls.id)?.results.find((item) => item.learnerId === match.id);
      if (!result || result.average === null || !result.complete) continue;
      const term = workspace.terms.find((item) => item.id === cls.termId);
      series.push({
        classId: cls.id,
        className: cls.name,
        termId: cls.termId,
        termName: term?.name ?? 'Term',
        sequence: term?.sequence ?? 0,
        average: result.average,
        position: result.finalPosition ?? result.provisionalPosition,
        subjects: Object.fromEntries(
          workspace.subjects
            .filter((subject) => subject.classId === cls.id)
            .map((subject) => [
              subject.id,
              {
                name: subject.name,
                percentage:
                  computeSubjectResults(workspace, subject.id).find(
                    (row) => row.learnerId === match.id,
                  )?.percentage ?? null,
              },
            ]),
        ),
      });
    }
    series.sort((a, b) => a.sequence - b.sequence || a.className.localeCompare(b.className));
    if (series.length < 2) continue;
    const first = series[0];
    const last = series[series.length - 1];
    rows.push({
      learnerId: learner.id,
      learnerName: learner.fullName,
      firstAverage: first.average,
      lastAverage: last.average,
      scoreChange: last.average - first.average,
      firstPosition: first.position,
      lastPosition: last.position,
      positionChange:
        first.position !== null && last.position !== null ? first.position - last.position : null,
      subjectChanges: Object.entries(last.subjects).map(([subjectId, latest]) => {
        const earlier = first.subjects[subjectId];
        return {
          subjectId,
          subjectName: latest.name,
          change:
            earlier && earlier.percentage !== null && latest.percentage !== null
              ? latest.percentage - earlier.percentage
              : null,
        };
      }),
    });
  }
  if (rows.length === 0) {
    return {
      insufficient: true as const,
      reason: 'At least two terms with comparable results are needed.',
    };
  }
  return {
    insufficient: false as const,
    improving: rows
      .filter((row) => row.scoreChange > 0)
      .sort((a, b) => b.scoreChange - a.scoreChange),
    declining: rows
      .filter((row) => row.scoreChange < 0)
      .sort((a, b) => a.scoreChange - b.scoreChange),
    stable: rows.filter((row) => row.scoreChange === 0),
    note: 'Improvement uses actual score changes, not class position alone.',
  };
}

export function atRiskLearners(workspace: Workspace, classId: string) {
  const learners = classLearners(workspace, classId);
  const overall = computeOverallResults(workspace, classId);
  const overallByLearner = new Map(overall.results.map((result) => [result.learnerId, result]));
  const subjects = workspace.subjects.filter((subject) => subject.classId === classId);
  const subjectResults = new Map(
    subjects.map((subject) => [subject.id, computeSubjectResults(workspace, subject.id)]),
  );
  const trends = performanceTrends(workspace, classId);
  const declining = new Map(
    trends.insufficient ? [] : trends.declining.map((row) => [row.learnerId, row]),
  );
  const acknowledgements = workspace.riskAcknowledgements;

  const rows = [];
  for (const learner of learners) {
    const overallResult = overallByLearner.get(learner.id);
    const indicators: { key: string; label: string; evidence: string }[] = [];
    if (
      overallResult?.complete &&
      overallResult.average !== null &&
      overallResult.average !== undefined &&
      overallResult.average <= workspace.settings.supportThreshold
    ) {
      indicators.push({
        key: 'overall-below-support',
        label: 'Overall average below support threshold',
        evidence: `${overallResult.average.toFixed(1)}% is below ${workspace.settings.supportThreshold}%.`,
      });
    }
    const supportSubjects = subjects
      .map((subject) => {
        const row = subjectResults
          .get(subject.id)
          ?.find((result) => result.learnerId === learner.id);
        return row?.complete === true &&
          row.percentage !== null &&
          row.percentage !== undefined &&
          row.percentage <= workspace.settings.supportThreshold
          ? `${subject.name}: ${row.percentage.toFixed(1)}%`
          : null;
      })
      .filter((value): value is string => value !== null);
    if (supportSubjects.length >= 2) {
      indicators.push({
        key: 'multiple-subjects-support',
        label: 'Multiple subjects need support',
        evidence: supportSubjects.join('; '),
      });
    }
    const missing = subjects.reduce(
      (sum, subject) =>
        sum +
        (subjectResults.get(subject.id)?.find((row) => row.learnerId === learner.id)
          ?.missingComponentIds.length ?? 0),
      0,
    );
    if (missing > 0) {
      indicators.push({
        key: 'missing-assessments',
        label: 'Missing assessment marks',
        evidence: `${missing} mark(s) outstanding.`,
      });
    }
    const trend = declining.get(learner.id);
    if (trend && Math.abs(trend.scoreChange) >= workspace.settings.declineThreshold) {
      indicators.push({
        key: 'declining-performance',
        label: 'Declining across terms',
        evidence: `${trend.scoreChange.toFixed(1)} points since the earlier term.`,
      });
    }
    if (indicators.length) {
      rows.push({
        learnerId: learner.id,
        learnerName: learner.fullName,
        average: overallResult?.average ?? null,
        indicators: indicators.map((indicator) => {
          const acknowledgement = acknowledgements.find(
            (row) => row.learnerId === learner.id && row.indicatorKey === indicator.key,
          );
          return {
            ...indicator,
            acknowledgement: acknowledgement?.status ?? 'open',
            note: acknowledgement?.note ?? '',
          };
        }),
      });
    }
  }
  return {
    learners: rows.sort((a, b) => b.indicators.length - a.indicators.length),
    note: 'Rule-based indicators with evidence. They are not diagnoses of any learning difficulty.',
  };
}

export function assessmentQuality(workspace: Workspace, classId: string) {
  const subjects = workspace.subjects.filter((subject) => subject.classId === classId);
  const rows = subjects.map((subject) => {
    const results = computeSubjectResults(workspace, subject.id);
    const complete = results.filter((result) => result.complete);
    const percentages = numbers(complete.map((result) => result.percentage));
    const scheme = workspace.schemes.find((item) => item.id === subject.schemeId);
    const components = scheme?.components ?? [];
    const marks = Object.values(workspace.marks).filter((mark) => mark.subjectId === subject.id);
    const componentAnalysis = components.map((component) => {
      const values = numbers(
        marks.filter((mark) => mark.componentId === component.id).map((mark) => mark.value),
      );
      const percentageValues = values.map((value) => (value / component.max) * 100);
      return {
        componentId: component.id,
        name: component.name,
        kind: component.kind,
        max: component.max,
        entered: values.length,
        averagePercentage: mean(percentageValues),
      };
    });
    const caValues = numbers(complete.map((result) => result.caTotal));
    const examValues = numbers(complete.map((result) => result.examScaled));
    const average = mean(percentages);
    return {
      subjectId: subject.id,
      subjectName: subject.name,
      learnerCount: results.length,
      completeCount: complete.length,
      completionRate: results.length ? complete.length / results.length : 0,
      average,
      median: median(percentages),
      distribution: distribution(percentages),
      belowThreshold: percentages.length
        ? percentages.filter((value) => value <= workspace.settings.supportThreshold).length /
          percentages.length
        : null,
      achievingTarget: percentages.length
        ? percentages.filter((value) => value >= workspace.settings.targetThreshold).length /
          percentages.length
        : null,
      caAverage: mean(caValues),
      examAverage: mean(examValues),
      caExamDifference:
        mean(caValues) !== null && mean(examValues) !== null
          ? mean(caValues)! - mean(examValues)!
          : null,
      unusuallyDifficult:
        average !== null &&
        percentages.length >= 3 &&
        average < workspace.settings.supportThreshold,
      componentAnalysis,
    };
  });
  return {
    subjects: rows,
    thresholds: {
      support: workspace.settings.supportThreshold,
      target: workspace.settings.targetThreshold,
    },
    questionLevelAvailable: false,
    note: 'Question-level analysis is not available because individual question marks are not captured.',
  };
}

export function subjectFor(workspace: Workspace, subjectId: string): Subject | undefined {
  return subjectById(workspace, subjectId);
}
