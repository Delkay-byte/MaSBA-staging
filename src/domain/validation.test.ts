import { describe, expect, it } from 'vitest';
import { validateWorkspace } from './validation';
import { makeWorkspace, setMark } from '../test/factories';

describe('workspace validation', () => {
  it('accepts a consistent workspace', () => {
    const workspace = makeWorkspace();
    expect(validateWorkspace(workspace)).toEqual([]);
  });

  it('rejects a mark outside its component maximum', () => {
    const workspace = makeWorkspace();
    setMark(workspace, 'learner_1', 'c_test1', 25);
    const issues = validateWorkspace(workspace);
    expect(issues.some((issue) => issue.code === 'mark-range')).toBe(true);
  });

  it('rejects orphan marks', () => {
    const workspace = makeWorkspace();
    setMark(workspace, 'learner_missing', 'c_test1', 10);
    const issues = validateWorkspace(workspace);
    expect(issues.some((issue) => issue.code === 'mark-orphan')).toBe(true);
  });

  it('rejects a scheme without exactly one exam component', () => {
    const workspace = makeWorkspace();
    workspace.schemes[0].components = workspace.schemes[0].components.filter(
      (c) => c.kind !== 'exam',
    );
    const issues = validateWorkspace(workspace);
    expect(issues.some((issue) => issue.code === 'scheme-exam')).toBe(true);
  });
});
