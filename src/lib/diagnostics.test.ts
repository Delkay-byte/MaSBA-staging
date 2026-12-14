import { describe, expect, it } from 'vitest';
import { buildDiagnostics } from './diagnostics';

describe('support diagnostics', () => {
  it('contains operational counts only, never learner data or credentials', () => {
    const bundle = buildDiagnostics({
      release: 'masba@1.0.0+test',
      status: 'error',
      mode: 'local',
      online: true,
      pendingCount: 3,
      conflictCount: 1,
      rejectedCount: 2,
      error: 'Bearer ya29.secret-token-value was rejected',
      message: 'Saving failed for SYNTHETIC LEARNER with mark 17',
      now: new Date('2026-12-14T12:00:00.000Z'),
    });
    const json = JSON.stringify(bundle);
    expect(bundle.counts).toEqual({ pending: 3, conflicts: 1, rejected: 2 });
    expect(bundle.generatedAt).toBe('2026-12-14T12:00:00.000Z');
    expect(json).not.toContain('ya29.secret-token-value');
    expect(json).toContain('Bearer [redacted]');
  });

  it('redacts long opaque tokens and caps messages', () => {
    const bundle = buildDiagnostics({
      release: 'masba@test',
      status: 'error',
      mode: 'local',
      online: false,
      pendingCount: 0,
      conflictCount: 0,
      rejectedCount: 0,
      error: 'key abcdefghijklmnopqrstuvwxyz0123456789ABCDEF rejected',
      message: 'save failed '.repeat(200),
    });
    expect(bundle.error).toBe('key [redacted] rejected');
    expect(bundle.message).toHaveLength(500);
  });
});
