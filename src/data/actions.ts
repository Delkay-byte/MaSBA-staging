import type {
  AssessmentComponent,
  AssessmentScheme,
  AuditAction,
  ClassGroup,
  Learner,
  Subject,
  Term,
  Workspace,
  AcademicYear,
  MarkEntry,
} from '../domain/types';
import { markKey } from '../domain/types';
import { newId, normalizeName, nowIso } from '../domain/ids';
import { computeOverallResults, computeSubjectResults } from '../domain/assessment';
import { createDefaultScheme } from './seed';

function mutate(workspace: Workspace, fn: (draft: Workspace) => void): Workspace {
  const draft = structuredClone(workspace);
  fn(draft);
  draft.updatedAt = nowIso();
  return draft;
}

function audit(
  workspace: Workspace,
  action: AuditAction,
  entityType: string,
  entityId: string,
  summary: string,
  actor = 'teacher',
): void {
  workspace.audits.unshift({
    id: newId('audit'),
    at: nowIso(),
    actor,
    action,
    entityType,
    entityId,
    summary,
  });
  workspace.audits = workspace.audits.slice(0, 500);
}

/** Finalized results are locked until an explicit, audited reopen. */
export function assertEditable(workspace: Workspace, subjectId: string, classId: string): void {
  const overall = workspace.finalizations[`final_overall_${classId}`];
  if (overall && !overall.reopenedAt) {
    throw new Error(
      'Overall results for this class are finalized. Reopen them before editing marks.',
    );
  }
  const subject = workspace.finalizations[`final_subject_${subjectId}`];
  if (subject && !subject.reopenedAt) {
    throw new Error('Results for this subject are finalized. Reopen them before editing marks.');
  }
}

export function createAcademicYear(workspace: Workspace, name: string): Workspace {
  return mutate(workspace, (draft) => {
    const timestamp = nowIso();
    const year: AcademicYear = {
      id: newId('year'),
      name,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.academicYears.push(year);
    draft.settings.activeAcademicYearId = year.id;
    audit(draft, 'class.create', 'academicYear', year.id, `Created academic year ${name}.`);
  });
}

export function createTerm(workspace: Workspace, academicYearId: string, name: string): Workspace {
  return mutate(workspace, (draft) => {
    const timestamp = nowIso();
    const term: Term = {
      id: newId('term'),
      academicYearId,
      name,
      sequence: draft.terms.filter((t) => t.academicYearId === academicYearId).length + 1,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.terms.push(term);
    draft.settings.activeTermId = term.id;
    audit(draft, 'term.create', 'term', term.id, `Created term ${name}.`);
  });
}

export function createClass(
  workspace: Workspace,
  termId: string,
  name: string,
  level: string,
): Workspace {
  return mutate(workspace, (draft) => {
    const timestamp = nowIso();
    const cls: ClassGroup = {
      id: newId('class'),
      termId,
      name,
      level,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.classes.push(cls);
    draft.settings.activeClassId = cls.id;
    audit(draft, 'class.create', 'class', cls.id, `Created class ${name}.`);
  });
}

export function addLearner(workspace: Workspace, classId: string, fullName: string): Workspace {
  return mutate(workspace, (draft) => {
    const timestamp = nowIso();
    const learner: Learner = {
      id: newId('learner'),
      classId,
      fullName: fullName.trim(),
      normalizedName: normalizeName(fullName),
      status: 'active',
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.learners.push(learner);
    audit(draft, 'learner.create', 'learner', learner.id, `Added learner ${learner.fullName}.`);
  });
}

export function updateLearner(
  workspace: Workspace,
  learnerId: string,
  patch: Partial<Pick<Learner, 'fullName' | 'status'>>,
): Workspace {
  return mutate(workspace, (draft) => {
    const learner = draft.learners.find((l) => l.id === learnerId);
    if (!learner) throw new Error('Learner not found.');
    if (patch.fullName !== undefined) {
      learner.fullName = patch.fullName.trim();
      learner.normalizedName = normalizeName(patch.fullName);
    }
    if (patch.status) learner.status = patch.status;
    learner.updatedAt = nowIso();
    audit(draft, 'learner.update', 'learner', learner.id, `Updated learner ${learner.fullName}.`);
  });
}

export function addSubject(
  workspace: Workspace,
  classId: string,
  name: string,
  schemeId?: string,
): Workspace {
  return mutate(workspace, (draft) => {
    const timestamp = nowIso();
    let scheme = draft.schemes.find((s) => s.id === schemeId);
    if (!scheme) {
      const base = draft.schemes.find((s) => s.id === draft.settings.defaultSchemeId);
      scheme = {
        ...(base ? structuredClone(base) : createDefaultScheme()),
        id: newId('scheme'),
        name: `${name} scheme`,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      draft.schemes.push(scheme);
    }
    const subject: Subject = {
      id: newId('subject'),
      classId,
      name: name.trim(),
      code: name.trim().slice(0, 3).toUpperCase(),
      schemeId: scheme.id,
      includeInOverall: true,
      assignedToMe: true,
      teacherLabel: '',
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.subjects.push(subject);
    audit(draft, 'subject.create', 'subject', subject.id, `Added subject ${subject.name}.`);
  });
}

export function updateSubject(
  workspace: Workspace,
  subjectId: string,
  patch: Partial<Pick<Subject, 'assignedToMe' | 'includeInOverall' | 'teacherLabel' | 'name'>>,
): Workspace {
  return mutate(workspace, (draft) => {
    const subject = draft.subjects.find((s) => s.id === subjectId);
    if (!subject) throw new Error('Subject not found.');
    if (patch.name !== undefined) {
      const trimmed = patch.name.trim();
      if (!trimmed) throw new Error('A subject needs a name.');
      subject.name = trimmed;
      subject.code = trimmed.slice(0, 3).toUpperCase();
    }
    if (patch.assignedToMe !== undefined) subject.assignedToMe = patch.assignedToMe;
    if (patch.includeInOverall !== undefined) subject.includeInOverall = patch.includeInOverall;
    if (patch.teacherLabel !== undefined) subject.teacherLabel = patch.teacherLabel.trim();
    subject.updatedAt = nowIso();
    audit(
      draft,
      'subject.update',
      'subject',
      subject.id,
      `Updated subject ${subject.name} (${subject.assignedToMe === false ? 'not mine' : 'mine'}, ${subject.includeInOverall ? 'counts' : 'does not count'} towards overall).`,
    );
  });
}

export function updateScheme(
  workspace: Workspace,
  schemeId: string,
  components: AssessmentComponent[],
  examScaleMax: number,
): Workspace {
  return mutate(workspace, (draft) => {
    const scheme = draft.schemes.find((s) => s.id === schemeId);
    if (!scheme) throw new Error('Assessment scheme not found.');
    if (components.filter((c) => c.kind === 'exam').length !== 1) {
      throw new Error('An assessment scheme needs exactly one examination component.');
    }
    for (const component of components) {
      if (!(component.max > 0)) throw new Error('Every component needs a positive maximum.');
    }
    scheme.components = components;
    scheme.examScaleMax = examScaleMax;
    scheme.updatedAt = nowIso();
    audit(draft, 'scheme.update', 'scheme', scheme.id, `Updated assessment scheme ${scheme.name}.`);
  });
}

export function setMark(
  workspace: Workspace,
  subjectId: string,
  learnerId: string,
  componentId: string,
  value: number | null,
): Workspace {
  return mutate(workspace, (draft) => {
    const subject = draft.subjects.find((s) => s.id === subjectId);
    const scheme = draft.schemes.find((s) => s.id === subject?.schemeId);
    const component = scheme?.components.find((c) => c.id === componentId);
    if (!subject || !component) throw new Error('Mark target not found.');
    assertEditable(draft, subjectId, subject.classId);
    if (value !== null && (value < 0 || value > component.max)) {
      throw new Error(`Mark must be between 0 and ${component.max}.`);
    }
    const entry: MarkEntry = {
      learnerId,
      subjectId,
      componentId,
      value,
      updatedAt: nowIso(),
    };
    draft.marks[markKey(subjectId, learnerId, componentId)] = entry;
    const learner = draft.learners.find((l) => l.id === learnerId);
    audit(
      draft,
      'mark.update',
      'mark',
      markKey(subjectId, learnerId, componentId),
      `${learner?.fullName ?? 'Learner'} · ${subject.name} · ${component.name}: ${value === null ? 'cleared' : value}.`,
    );
  });
}

export interface BulkMark {
  subjectId: string;
  learnerId: string;
  componentId: string;
  value: number | null;
}

export function setMarksBulk(workspace: Workspace, marks: BulkMark[]): Workspace {
  return mutate(workspace, (draft) => {
    for (const mark of marks) {
      const subject = draft.subjects.find((s) => s.id === mark.subjectId);
      const scheme = draft.schemes.find((s) => s.id === subject?.schemeId);
      const component = scheme?.components.find((c) => c.id === mark.componentId);
      if (!subject || !component) continue;
      assertEditable(draft, mark.subjectId, subject.classId);
      if (mark.value !== null && (mark.value < 0 || mark.value > component.max)) continue;
      draft.marks[markKey(mark.subjectId, mark.learnerId, mark.componentId)] = {
        learnerId: mark.learnerId,
        subjectId: mark.subjectId,
        componentId: mark.componentId,
        value: mark.value,
        updatedAt: nowIso(),
      };
    }
    audit(draft, 'mark.bulk', 'mark', 'bulk', `Updated ${marks.length} marks in bulk.`);
  });
}

export function finalizeResults(
  workspace: Workspace,
  scope: 'subject' | 'overall',
  classId: string,
  subjectId?: string,
  note?: string,
): Workspace {
  return mutate(workspace, (draft) => {
    if (scope === 'overall') {
      const overall = computeOverallResults(draft, classId);
      if (!overall.finalReady) {
        throw new Error(
          overall.blockingReason === 'fewer-than-two-subjects'
            ? 'Overall results need at least two required subjects with results.'
            : 'Overall results cannot be finalized until every learner has complete results for all required subjects.',
        );
      }
    } else if (subjectId) {
      const subjectResults = computeSubjectResults(draft, subjectId);
      if (subjectResults.length === 0 || subjectResults.some((result) => !result.complete)) {
        throw new Error('Subject results cannot be finalized while marks are incomplete.');
      }
    }
    const id = scope === 'subject' ? `final_subject_${subjectId}` : `final_overall_${classId}`;
    draft.finalizations[id] = {
      id,
      scope,
      subjectId,
      classId,
      finalizedAt: nowIso(),
      finalizedBy: 'teacher',
      note,
    };
    audit(
      draft,
      'results.finalize',
      scope,
      subjectId ?? classId,
      `Finalized ${scope === 'subject' ? 'subject results' : 'overall class results'}.`,
    );
  });
}

export function reopenResults(
  workspace: Workspace,
  finalizationId: string,
  note: string,
): Workspace {
  return mutate(workspace, (draft) => {
    const finalization = draft.finalizations[finalizationId];
    if (!finalization) throw new Error('Finalized results not found.');
    finalization.reopenedAt = nowIso();
    finalization.reopenedBy = 'teacher';
    finalization.note = note;
    audit(
      draft,
      'results.reopen',
      finalization.scope,
      finalization.subjectId ?? finalization.classId,
      `Reopened results: ${note}`,
    );
  });
}

export function updateSettings(
  workspace: Workspace,
  patch: Partial<Workspace['settings']>,
): Workspace {
  return mutate(workspace, (draft) => {
    draft.settings = { ...draft.settings, ...patch };
    audit(draft, 'settings.update', 'settings', 'settings', 'Updated application settings.');
  });
}

export function replaceWorkspace(workspace: Workspace, reason: string): Workspace {
  return mutate(workspace, (draft) => {
    audit(draft, 'backup.restore', 'workspace', 'workspace', reason);
  });
}

/**
 * Starts a new term or class from an existing class roster and subject setup.
 * Marks are deliberately not copied: a new term starts clean.
 */
export function reuseClassStructure(
  workspace: Workspace,
  sourceClassId: string,
  options: { termName: string; className?: string },
): Workspace {
  return mutate(workspace, (draft) => {
    const sourceClass = draft.classes.find((c) => c.id === sourceClassId);
    if (!sourceClass) throw new Error('Source class not found.');
    const sourceTerm = draft.terms.find((t) => t.id === sourceClass.termId);
    if (!sourceTerm) throw new Error('Source term not found.');
    const timestamp = nowIso();

    const term: Term = {
      id: newId('term'),
      academicYearId: sourceTerm.academicYearId,
      name: options.termName,
      sequence:
        draft.terms.filter((t) => t.academicYearId === sourceTerm.academicYearId).length + 1,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.terms.push(term);

    const cls: ClassGroup = {
      id: newId('class'),
      termId: term.id,
      name: options.className || sourceClass.name,
      level: sourceClass.level,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.classes.push(cls);

    for (const learner of draft.learners.filter(
      (l) => l.classId === sourceClassId && l.status === 'active',
    )) {
      draft.learners.push({
        ...learner,
        id: newId('learner'),
        classId: cls.id,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }

    for (const subject of draft.subjects.filter((s) => s.classId === sourceClassId)) {
      const sourceScheme = draft.schemes.find((s) => s.id === subject.schemeId);
      let schemeId = subject.schemeId;
      if (sourceScheme) {
        const scheme: AssessmentScheme = {
          ...structuredClone(sourceScheme),
          id: newId('scheme'),
          name: `${subject.name} scheme`,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        draft.schemes.push(scheme);
        schemeId = scheme.id;
      }
      draft.subjects.push({
        ...subject,
        id: newId('subject'),
        classId: cls.id,
        schemeId,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }

    draft.settings.activeTermId = term.id;
    draft.settings.activeClassId = cls.id;
    audit(
      draft,
      'class.create',
      'class',
      cls.id,
      `Started ${term.name} from ${sourceClass.name} without carrying marks.`,
    );
  });
}
