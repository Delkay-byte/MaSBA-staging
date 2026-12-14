import { describe, expect, it } from 'vitest';
import { median, rankScores, roundScore } from '../domain/ranking';

describe('rankScores', () => {
  it('uses competition ranking for ties', () => {
    const positions = rankScores([
      { id: 'A', score: 95 },
      { id: 'B', score: 90 },
      { id: 'C', score: 90 },
      { id: 'D', score: 82 },
    ]);
    expect(positions.get('A')).toBe(1);
    expect(positions.get('B')).toBe(2);
    expect(positions.get('C')).toBe(2);
    expect(positions.get('D')).toBe(4);
  });

  it('handles multiple tie groups', () => {
    const positions = rankScores([
      { id: 'A', score: 100 },
      { id: 'B', score: 100 },
      { id: 'C', score: 100 },
      { id: 'D', score: 50 },
    ]);
    expect([...positions.values()]).toEqual([1, 1, 1, 4]);
  });

  it('treats floating point noise as a tie', () => {
    const positions = rankScores([
      { id: 'A', score: 0.1 + 0.2 },
      { id: 'B', score: 0.3 },
    ]);
    expect(positions.get('A')).toBe(1);
    expect(positions.get('B')).toBe(1);
  });

  it('does not break a genuine tie alphabetically into different positions', () => {
    const positions = rankScores([
      { id: 'Z', score: 70 },
      { id: 'A', score: 70 },
    ]);
    expect(positions.get('Z')).toBe(1);
    expect(positions.get('A')).toBe(1);
  });

  it('handles negative and zero scores', () => {
    const positions = rankScores([
      { id: 'A', score: 0 },
      { id: 'B', score: -5 },
    ]);
    expect(positions.get('A')).toBe(1);
    expect(positions.get('B')).toBe(2);
  });
});

describe('roundScore', () => {
  it('rounds to six decimal places', () => {
    expect(roundScore(1.0000004)).toBe(1);
    expect(roundScore(1.1234567)).toBe(1.123457);
  });
});

describe('median', () => {
  it('returns null for an empty list', () => expect(median([])).toBeNull());
  it('handles odd and even lengths', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});
