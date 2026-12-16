import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HandoverPanel } from './HandoverPanel';
import type { ClassMember, SharedClass } from '../cloud/collabGateway';

vi.mock('../app/hooks', () => ({
  useSync: () => ({
    collab: {
      handovers: vi.fn(),
      initiateHandover: vi.fn(),
      cancelHandover: vi.fn(),
      acceptHandover: vi.fn(),
    },
  }),
  useToast: () => vi.fn(),
}));

const cls: SharedClass = {
  classId: 'class_doc_1',
  clientId: 'class_1',
  name: 'Synthetic Class',
  level: 'Basic One',
  termName: 'Term 1',
  role: 'class_teacher',
  permissions: { view: true, enterMarks: true, edit: true, finalize: true },
  revision: 1,
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const member = (overrides: Partial<ClassMember>): ClassMember => ({
  userId: 'user_1',
  name: 'Synthetic Teacher',
  email: 'teacher@example.com',
  role: 'class_teacher',
  status: 'active',
  ...overrides,
});

describe('HandoverPanel Class Teacher display', () => {
  it('shows a loading state instead of "Not recorded" while members load', () => {
    render(<HandoverPanel cls={cls} members={[]} loading handovers={[]} onChanged={() => {}} />);
    expect(screen.getByText(/Loading…/)).toBeInTheDocument();
    expect(screen.queryByText(/Not recorded/)).not.toBeInTheDocument();
  });

  it('shows the active Class Teacher from membership records', () => {
    render(
      <HandoverPanel
        cls={cls}
        members={[
          member({ userId: 'ct_1', name: 'Class Teacher One' }),
          member({ userId: 'st_1', name: 'Subject Teacher', role: 'subject_teacher' }),
        ]}
        handovers={[]}
        onChanged={() => {}}
      />,
    );
    expect(screen.getByText('Class Teacher One')).toBeInTheDocument();
    expect(screen.queryByText(/Not recorded/)).not.toBeInTheDocument();
  });

  it('reports a legacy inconsistency instead of silently inventing a Class Teacher', () => {
    const { rerender } = render(
      <HandoverPanel
        cls={cls}
        members={[member({ role: 'subject_teacher', name: 'Subject Teacher' })]}
        handovers={[]}
        onChanged={() => {}}
      />,
    );
    expect(screen.getByText(/no active Class Teacher membership/)).toBeInTheDocument();
    rerender(
      <HandoverPanel
        cls={cls}
        members={[
          member({ userId: 'ct_1', name: 'Class Teacher One' }),
          member({ userId: 'ct_2', name: 'Class Teacher Two' }),
        ]}
        handovers={[]}
        onChanged={() => {}}
      />,
    );
    expect(screen.getByText(/more than one active Class Teacher/)).toBeInTheDocument();
  });
});
