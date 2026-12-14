/**
 * Competition ranking ("1224") matching Excel RANK(...) behaviour:
 * equal scores share a position and the next position is skipped.
 *
 * Scores are compared at a fixed precision so floating point noise from
 * decimal marks cannot silently break a genuine tie.
 */

export const SCORE_PRECISION = 6;

export function roundScore(value: number): number {
  const factor = 10 ** SCORE_PRECISION;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export interface RankInput {
  id: string;
  score: number;
}

export function rankScores(inputs: RankInput[]): Map<string, number> {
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

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

export function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
