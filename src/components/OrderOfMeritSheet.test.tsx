import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OrderOfMeritSheet } from './OrderOfMeritSheet';
import { createDefaultScheme, createEmptyWorkspace } from '../data/seed';
import { buildOrderOfMerit } from '../domain/orderOfMerit';
import type { Workspace } from '../domain/types';

const at = '2026-01-01T00:00:00.000Z';

function workspaceWith(learnerNames: string[], subjectNames: string[]): Workspace {
  const workspace = createEmptyWorkspace();
  const year = { id: 'year1', name: '2026/2027', createdAt: at, updatedAt: at };
  const term = {
    id: 'term1',
    academicYearId: year.id,
    name: 'First Term',
    sequence: 1,
    createdAt: at,
    updatedAt: at,
  };
  workspace.academicYears = [year];
  workspace.terms = [term];
  workspace.classes = [
    {
      id: 'class1',
      termId: term.id,
      name: 'Basic 5 A',
      level: 'Basic 5',
      createdAt: at,
      updatedAt: at,
    },
  ];
  const scheme = createDefaultScheme('scheme1');
  workspace.schemes = [scheme];
  workspace.learners = learnerNames.map((name, index) => ({
    id: `learner_${index + 1}`,
    classId: 'class1',
    fullName: name,
    normalizedName: name.toLowerCase(),
    status: 'active' as const,
    createdAt: at,
    updatedAt: at,
  }));
  workspace.subjects = subjectNames.map((name, index) => ({
    id: `subject_${index + 1}`,
    classId: 'class1',
    name,
    code: name.slice(0, 3).toUpperCase(),
    schemeId: scheme.id,
    includeInOverall: true,
    assignedToMe: true,
    createdAt: at,
    updatedAt: at,
  }));
  workspace.settings.schoolName = 'Synthetic School';
  workspace.settings.schoolSubheading = 'Synthetic Foundation';
  return workspace;
}

function fillTotal(workspace: Workspace, learnerId: string, subjectId: string, total: number) {
  for (const component of workspace.schemes[0].components) {
    workspace.marks[`${subjectId}::${learnerId}::${component.id}`] = {
      learnerId,
      subjectId,
      componentId: component.id,
      value: component.kind === 'ca' ? component.max : (total - 50) * 2,
      updatedAt: at,
    };
  }
}

describe('OrderOfMeritSheet', () => {
  it('keeps TOTAL and POSITION IN CLASS as the final header columns', () => {
    const workspace = workspaceWith(['Ama'], ['ENGLISH LANGUAGE', 'MATHEMATICS', 'SCIENCE']);
    render(<OrderOfMeritSheet data={buildOrderOfMerit(workspace, 'class1')!} />);
    const headers = screen.getAllByRole('columnheader').map((cell) => cell.textContent);
    expect(headers).toEqual([
      'NAME OF PUPILS',
      'ENG. LANG',
      'MATHS',
      'SCIENCE',
      'TOTAL',
      'POSITION IN CLASS',
    ]);
  });

  it('never renders an OWOP column for Basic 1-9', () => {
    const workspace = workspaceWith(
      ['Ama'],
      ['ENGLISH LANGUAGE', 'OUR WORLD OUR PEOPLE (OWOP)', 'MATHEMATICS'],
    );
    render(<OrderOfMeritSheet data={buildOrderOfMerit(workspace, 'class1')!} />);
    expect(screen.queryByText('OWOP')).toBeNull();
  });

  it('renders the three-line heading with the configured identity', () => {
    const workspace = workspaceWith(['Ama'], ['SCIENCE']);
    const { container } = render(
      <OrderOfMeritSheet data={buildOrderOfMerit(workspace, 'class1')!} />,
    );
    const headings = [
      ...container.querySelectorAll('.oom-head h1, .oom-head h2, .oom-head h3'),
    ].map((heading) => heading.textContent);
    expect(headings).toEqual([
      'Synthetic School',
      'Synthetic Foundation',
      'ORDER OF MERIT BASIC 5 A',
    ]);
    const meta = container.querySelector('.oom-meta')!;
    expect(meta.textContent).toContain('TERM: 1 of 2026/2027 EXAM');
    expect(meta.textContent).toContain('NO. IN CLASS: 1');
    expect(meta.textContent).not.toContain('EXAM NO. IN CLASS');
  });

  it('prints a note when TOTAL does not explain POSITION', () => {
    const workspace = workspaceWith(['A', 'B'], ['SCIENCE', 'MATHS']);
    workspace.settings.overallWeighting = 'custom';
    workspace.settings.subjectWeights = { subject_1: 3, subject_2: 1 };
    fillTotal(workspace, 'learner_1', 'subject_1', 90);
    fillTotal(workspace, 'learner_1', 'subject_2', 50);
    fillTotal(workspace, 'learner_2', 'subject_1', 70);
    fillTotal(workspace, 'learner_2', 'subject_2', 90);
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.totalPositionConsistent).toBe(false);
    render(<OrderOfMeritSheet data={document} />);
    expect(screen.getByText(/TOTAL does not determine/i)).toBeInTheDocument();
  });

  it('keeps 25 rows for a small class, with genuine blank rows', () => {
    const workspace = workspaceWith(['Ama', 'Kofi', 'Efua'], ['SCIENCE']);
    const { container } = render(
      <OrderOfMeritSheet data={buildOrderOfMerit(workspace, 'class1')!} />,
    );
    expect(container.querySelectorAll('.oom-table tbody tr')).toHaveLength(25);
    expect(container.querySelectorAll('.oom-blank-row')).toHaveLength(22);
  });

  it('shows a decimal score and a genuine zero, and leaves a blank score empty', () => {
    const workspace = workspaceWith(['Decimal', 'Zero', 'Blank'], ['SCIENCE']);
    fillTotal(workspace, 'learner_1', 'subject_1', 84.5);
    for (const component of workspace.schemes[0].components) {
      workspace.marks[`subject_1::learner_2::${component.id}`] = {
        learnerId: 'learner_2',
        subjectId: 'subject_1',
        componentId: component.id,
        value: 0,
        updatedAt: at,
      };
    }
    render(<OrderOfMeritSheet data={buildOrderOfMerit(workspace, 'class1')!} />);
    const decimalRow = screen.getByText('Decimal').closest('tr')!;
    expect(within(decimalRow).getAllByText('84.5')).toHaveLength(2);
    const zeroRow = screen.getByText('Zero').closest('tr')!;
    expect(within(zeroRow).getAllByText('0')).toHaveLength(2);
    const blankRow = screen.getByText('Blank').closest('tr')!;
    expect(within(blankRow).queryByText('0')).toBeNull();
  });

  it('prints a long learner name in full', () => {
    const longName = 'Nana Kwabena Osei-Bonsu Mensah-Agyeman Boateng';
    const workspace = workspaceWith([longName], ['SCIENCE']);
    render(<OrderOfMeritSheet data={buildOrderOfMerit(workspace, 'class1')!} />);
    expect(screen.getByText(longName)).toBeInTheDocument();
  });

  it('marks a draft clearly and removes the stamp when official', () => {
    const workspace = workspaceWith(['Ama'], ['SCIENCE', 'MATHEMATICS']);
    const draft = buildOrderOfMerit(workspace, 'class1')!;
    expect(draft.status).toBe('draft');
    const { unmount } = render(<OrderOfMeritSheet data={draft} />);
    expect(screen.getByText(/DRAFT \/ PROVISIONAL/i)).toBeInTheDocument();
    unmount();

    fillTotal(workspace, 'learner_1', 'subject_1', 80);
    fillTotal(workspace, 'learner_1', 'subject_2', 70);
    for (const subject of workspace.subjects) {
      workspace.finalizations[`final_subject_${subject.id}`] = {
        id: `final_subject_${subject.id}`,
        scope: 'subject',
        subjectId: subject.id,
        classId: 'class1',
        finalizedAt: at,
        finalizedBy: 'teacher',
      };
    }
    workspace.finalizations['final_overall_class1'] = {
      id: 'final_overall_class1',
      scope: 'overall',
      classId: 'class1',
      finalizedAt: at,
      finalizedBy: 'teacher',
    };
    const official = buildOrderOfMerit(workspace, 'class1')!;
    expect(official.status).toBe('official');
    const { container: officialContainer } = render(<OrderOfMeritSheet data={official} />);
    expect(officialContainer.querySelector('.oom-draft-stamp')).toBeNull();
  });

  it('repeats the header on continuation pages', () => {
    const names = Array.from({ length: 26 }, (_, index) => `Learner ${index + 1}`);
    const workspace = workspaceWith(names, ['SCIENCE']);
    const { container } = render(
      <OrderOfMeritSheet data={buildOrderOfMerit(workspace, 'class1')!} />,
    );
    const pages = container.querySelectorAll('.order-of-merit-page');
    expect(pages).toHaveLength(2);
    for (const page of pages) {
      expect(within(page as HTMLElement).getByText('NAME OF PUPILS')).toBeInTheDocument();
      expect(within(page as HTMLElement).getByText('POSITION IN CLASS')).toBeInTheDocument();
    }
    expect(container.querySelectorAll('.oom-table tbody tr')).toHaveLength(26);
  });
});
