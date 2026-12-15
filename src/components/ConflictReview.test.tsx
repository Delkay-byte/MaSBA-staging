import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { makeWorkspace, setMark } from '../test/factories';
import { buildConflictReview, type ConflictReview } from '../offline/conflictReview';
import { ConflictReviewCard } from './ConflictReview';

function review() {
  const base = makeWorkspace({ learnerNames: ['Ada Lovelace'] });
  setMark(base, 'learner_1', 'c_test1', 5);
  const local = structuredClone(base);
  setMark(local, 'learner_1', 'c_test1', 10);
  const cloud = structuredClone(base);
  setMark(cloud, 'learner_1', 'c_test1', 18);
  return buildConflictReview({
    conflict: {
      operationId: 'op-1',
      localWorkspaceJson: JSON.stringify(local),
      serverRevision: 4,
      serverSnapshotRevision: 4,
      baseRevision: 1,
      baseWorkspaceJson: JSON.stringify(base),
      detectedAt: '2026-12-15T19:38:00.000Z',
      changes: [
        { entityType: 'mark', entityId: 'subject_1::learner_1::c_test1', action: 'update' },
      ],
    },
    cloudWorkspace: cloud,
  });
}

describe('ConflictReviewCard', () => {
  it('shows the record, all three values, and requires confirmation', () => {
    const onKeepLocal = vi.fn();
    const onUseCloud = vi.fn();
    render(
      <ConflictReviewCard
        review={review()}
        busy={false}
        onKeepLocal={onKeepLocal}
        onUseCloud={onUseCloud}
        onReload={vi.fn()}
      />,
    );
    expect(screen.getByText(/Mark: Ada Lovelace/)).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.getByText('10')).toBeTruthy();
    expect(screen.getByText('18')).toBeTruthy();
    expect(screen.getAllByText('Changed').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Keep my copy' }));
    expect(screen.getByText(/will be sent to the cloud/)).toBeTruthy();
    expect(onKeepLocal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm: keep my copy' }));
    expect(onKeepLocal).toHaveBeenCalledTimes(1);
    expect(onUseCloud).not.toHaveBeenCalled();
  });

  it('disables both choices when the cloud copy could not be loaded', () => {
    const noCloud: ConflictReview = {
      ...review(),
      hasCloudVersion: false,
      serverSnapshotRevision: undefined,
      cloudUnavailableReason: 'auth-required',
      explanation: 'This device is not signed in, so the current cloud copy could not be checked.',
    };
    render(
      <ConflictReviewCard
        review={noCloud}
        busy={false}
        onKeepLocal={vi.fn()}
        onUseCloud={vi.fn()}
        onReload={vi.fn()}
      />,
    );
    expect(screen.getAllByText(/not signed in/i).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Keep my copy' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Use cloud copy' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Check again' })).toHaveProperty('disabled', false);
    // A failed load must never be presented as a record absent from the cloud.
    expect(screen.queryByText(/not present in the cloud copy checked/)).toBeNull();
  });

  it('explains the finalization effect before confirming', () => {
    const fin = review();
    fin.records = [
      {
        ...fin.records[0],
        entityType: 'finalization',
        entityId: 'final_subject_subject_1',
        typeLabel: 'Finalization',
        title: 'Subject results finalization — English Language',
      },
    ];
    render(
      <ConflictReviewCard
        review={fin}
        busy={false}
        onKeepLocal={vi.fn()}
        onUseCloud={vi.fn()}
        onReload={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Keep my copy' }));
    expect(screen.getByText(/Finalization effect/)).toBeTruthy();
    expect(screen.getByText(/cannot accept mark changes until/)).toBeTruthy();
  });

  it('explains the cloud choice consequences before applying it', () => {
    const onUseCloud = vi.fn();
    render(
      <ConflictReviewCard
        review={review()}
        busy={false}
        onKeepLocal={vi.fn()}
        onUseCloud={onUseCloud}
        onReload={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use cloud copy' }));
    expect(screen.getByText(/stay in the conflict history/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm: use cloud copy' }));
    expect(onUseCloud).toHaveBeenCalledTimes(1);
  });
});
