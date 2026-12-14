import type { Workspace } from './types';
import { SCHEMA_VERSION, markKey } from './types';
import { schemeById, activeLearners } from './assessment';

export interface ValidationIssue {
  code: string;
  message: string;
  entityId?: string;
}

/**
 * Structural and referential checks used before importing, restoring or
 * finalizing. A workspace that fails these checks must never be persisted or
 * used to publish results.
 */
export function validateWorkspace(workspace: Workspace): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const push = (code: string, message: string, entityId?: string) =>
    issues.push({ code, message, entityId });

  if (workspace.schemaVersion !== SCHEMA_VERSION) {
    push('schema', `Unsupported schema version ${workspace.schemaVersion}.`);
  }

  const unique = <T extends { id: string }>(items: T[], label: string) => {
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.id)) push('duplicate-id', `Duplicate ${label} id ${item.id}.`, item.id);
      seen.add(item.id);
    }
  };
  unique(workspace.academicYears, 'academic year');
  unique(workspace.terms, 'term');
  unique(workspace.classes, 'class');
  unique(workspace.learners, 'learner');
  unique(workspace.subjects, 'subject');
  unique(workspace.schemes, 'assessment scheme');

  const yearIds = new Set(workspace.academicYears.map((y) => y.id));
  for (const term of workspace.terms) {
    if (!yearIds.has(term.academicYearId))
      push('orphan', `Term ${term.name} references a missing academic year.`, term.id);
  }
  const termIds = new Set(workspace.terms.map((t) => t.id));
  for (const cls of workspace.classes) {
    if (!termIds.has(cls.termId))
      push('orphan', `Class ${cls.name} references a missing term.`, cls.id);
  }
  const classIds = new Set(workspace.classes.map((c) => c.id));
  for (const learner of workspace.learners) {
    if (!classIds.has(learner.classId))
      push('orphan', `Learner ${learner.fullName} references a missing class.`, learner.id);
  }
  const schemeIds = new Set(workspace.schemes.map((s) => s.id));
  for (const subject of workspace.subjects) {
    if (!classIds.has(subject.classId))
      push('orphan', `Subject ${subject.name} references a missing class.`, subject.id);
    if (!schemeIds.has(subject.schemeId))
      push('orphan', `Subject ${subject.name} references a missing assessment scheme.`, subject.id);
  }

  for (const [key, entry] of Object.entries(workspace.marks)) {
    const expected = markKey(entry.subjectId, entry.learnerId, entry.componentId);
    if (key !== expected) push('mark-key', `Mark key ${key} does not match its record.`, key);
    const subject = workspace.subjects.find((s) => s.id === entry.subjectId);
    const learner = workspace.learners.find((l) => l.id === entry.learnerId);
    if (!subject) push('mark-orphan', `Mark ${key} references a missing subject.`, key);
    if (!learner) push('mark-orphan', `Mark ${key} references a missing learner.`, key);
    if (subject) {
      const scheme = schemeById(workspace, subject.schemeId);
      const component = scheme?.components.find((c) => c.id === entry.componentId);
      if (!component) push('mark-orphan', `Mark ${key} references a missing component.`, key);
      if (component && entry.value !== null) {
        if (!Number.isFinite(entry.value) || entry.value < 0 || entry.value > component.max) {
          push('mark-range', `Mark ${key} is outside 0–${component.max}.`, key);
        }
      }
    }
  }

  for (const scheme of workspace.schemes) {
    if (scheme.components.filter((c) => c.kind === 'exam').length !== 1) {
      push(
        'scheme-exam',
        `Assessment scheme ${scheme.name} must have exactly one examination component.`,
        scheme.id,
      );
    }
    for (const component of scheme.components) {
      if (!(component.max > 0))
        push('scheme-max', `Component ${component.name} must have a positive maximum.`, scheme.id);
    }
  }

  for (const cls of workspace.classes) {
    if (activeLearners(workspace, cls.id).length === 0) {
      push('empty-class', `Class ${cls.name} has no active learners.`, cls.id);
    }
  }

  return issues;
}
