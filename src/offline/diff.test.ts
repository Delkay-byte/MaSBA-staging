import { describe, expect, it } from 'vitest';
import { createEmptyWorkspace } from '../data/seed';
import type { Workspace } from '../domain/types';
import { diffWorkspace } from './diff';
import { planCollabOperations } from './collabOps';

describe('workspace difference tolerance', () => {
  it('handles an imported workspace that omits optional collections', () => {
    const previous = createEmptyWorkspace();
    const next = {
      ...createEmptyWorkspace(),
      riskAcknowledgements: undefined,
      interventions: undefined,
      observations: undefined,
    } as unknown as Workspace;
    expect(() => diffWorkspace(previous, next)).not.toThrow();
    expect(() => planCollabOperations(previous, next)).not.toThrow();
  });

  it('reports a mark change as one operation', () => {
    const previous = createEmptyWorkspace();
    const next = structuredClone(previous);
    next.marks['subject::learner::component'] = {
      learnerId: 'learner',
      subjectId: 'subject',
      componentId: 'component',
      value: 5,
      updatedAt: '2026-12-14T12:00:00.000Z',
    };
    expect(diffWorkspace(previous, next)).toEqual([
      { entityType: 'mark', entityId: 'subject::learner::component', action: 'create' },
    ]);
  });
});
