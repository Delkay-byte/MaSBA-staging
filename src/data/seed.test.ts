import { describe, expect, it } from 'vitest';
import { createEmptyWorkspace } from './seed';

describe('empty workspace', () => {
  it('starts with no classes, learners, subjects or marks', () => {
    const workspace = createEmptyWorkspace();
    expect(workspace.academicYears).toEqual([]);
    expect(workspace.terms).toEqual([]);
    expect(workspace.classes).toEqual([]);
    expect(workspace.learners).toEqual([]);
    expect(workspace.subjects).toEqual([]);
    expect(workspace.marks).toEqual({});
    expect(workspace.finalizations).toEqual({});
    expect(workspace.audits).toEqual([]);
    expect(workspace.settings.activeClassId).toBeNull();
  });

  it('ships one configurable workbook-equivalent scheme and no pass mark', () => {
    const workspace = createEmptyWorkspace();
    expect(workspace.schemes).toHaveLength(1);
    expect(workspace.schemes[0].components.map((component) => component.max)).toEqual([
      20, 10, 10, 10, 100,
    ]);
    expect(workspace.settings.passThreshold).toBeNull();
  });
});
