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
  Intervention,
  Observation,
  RiskAcknowledgement,
} from '../domain/types';
import { markKey } from '../domain/types';
import { newId, normalizeName, nowIso } from '../domain/ids';
import { computeOverallResults, computeSubjectResults } from '../domain/assessment';
import {
  cleanAdmissionNumber,
  findAdmissionConflict,
  learnerMasterId,
  validateAdmissionNumberFormat,
} from '../domain/admissionNumbers';
import { isBasicOneToNine, isOwopSubjectName, owopCreationError } from '../domain/owop';

function normalizedLabel(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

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
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Enter an academic year name.');
  if (
    workspace.academicYears.some((year) => normalizedLabel(year.name) === normalizedLabel(trimmed))
  ) {
    throw new Error(`An academic year named ${trimmed} already exists.`);
  }
  return mutate(workspace, (draft) => {
    const timestamp = nowIso();
    const year: AcademicYear = {
      id: newId('year'),
      name: trimmed,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.academicYears.push(year);
    draft.settings.activeAcademicYearId = year.id;
    audit(draft, 'class.create', 'academicYear', year.id, `Created academic year ${trimmed}.`);
  });
}

export function createTerm(workspace: Workspace, academicYearId: string, name: string): Workspace {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Enter a term name.');
  if (!workspace.academicYears.some((year) => year.id === academicYearId)) {
    throw new Error('Choose an academic year.');
  }
  if (
    workspace.terms.some(
      (term) =>
        term.academicYearId === academicYearId &&
        normalizedLabel(term.name) === normalizedLabel(trimmed),
    )
  ) {
    throw new Error(`A term named ${trimmed} already exists in this academic year.`);
  }
  return mutate(workspace, (draft) => {
    const timestamp = nowIso();
    const term: Term = {
      id: newId('term'),
      academicYearId,
      name: trimmed,
      sequence: draft.terms.filter((t) => t.academicYearId === academicYearId).length + 1,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.terms.push(term);
    draft.settings.activeTermId = term.id;
    audit(draft, 'term.create', 'term', term.id, `Created term ${trimmed}.`);
  });
}

export function createClass(
  workspace: Workspace,
  termId: string,
  name: string,
  level: string,
): Workspace {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Enter a class name.');
  if (!workspace.terms.some((term) => term.id === termId)) throw new Error('Choose a term.');
  if (
    workspace.classes.some(
      (cls) => cls.termId === termId && normalizedLabel(cls.name) === normalizedLabel(trimmed),
    )
  ) {
    throw new Error(`A class named ${trimmed} already exists in this term.`);
  }
  return mutate(workspace, (draft) => {
    const timestamp = nowIso();
    const cls: ClassGroup = {
      id: newId('class'),
      termId,
      name: trimmed,
      level: level.trim() || trimmed,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.classes.push(cls);
    draft.settings.activeClassId = cls.id;
    audit(draft, 'class.create', 'class', cls.id, `Created class ${trimmed}.`);
  });
}

export interface ClassSetupInput {
  academicYearId?: string;
  newAcademicYearName?: string;
  termId?: string;
  newTermName?: string;
  className: string;
  level: string;
}

/**
 * Creates a class together with its academic year and term in one guided step.
 * Existing selections are reused; duplicate years, terms or classes are refused.
 */
export function createClassSetup(workspace: Workspace, input: ClassSetupInput): Workspace {
  const className = input.className.trim();
  if (!className) throw new Error('Enter a class name.');
  const level = input.level.trim() || className;
  const newYearName = input.newAcademicYearName?.trim() ?? '';
  const newTermName = input.newTermName?.trim() ?? '';
  if (!newYearName && !input.academicYearId) throw new Error('Choose or create an academic year.');
  if (!newTermName && !input.termId) throw new Error('Choose or create a term.');
  if (newYearName) {
    if (
      workspace.academicYears.some(
        (year) => normalizedLabel(year.name) === normalizedLabel(newYearName),
      )
    ) {
      throw new Error(
        `An academic year named ${newYearName} already exists. Choose it in the list instead.`,
      );
    }
  }
  return mutate(workspace, (draft) => {
    const timestamp = nowIso();
    let yearId = input.academicYearId ?? '';
    if (newYearName) {
      const year: AcademicYear = {
        id: newId('year'),
        name: newYearName,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      draft.academicYears.push(year);
      yearId = year.id;
      audit(draft, 'class.create', 'academicYear', year.id, `Created academic year ${year.name}.`);
    }
    if (!draft.academicYears.some((year) => year.id === yearId)) {
      throw new Error('Choose or create an academic year.');
    }
    if (newTermName) {
      if (
        draft.terms.some(
          (term) =>
            term.academicYearId === yearId &&
            normalizedLabel(term.name) === normalizedLabel(newTermName),
        )
      ) {
        throw new Error(
          `A term named ${newTermName} already exists in this academic year. Choose it instead.`,
        );
      }
    }
    let termId = input.termId ?? '';
    if (newTermName) {
      const term: Term = {
        id: newId('term'),
        academicYearId: yearId,
        name: newTermName,
        sequence: draft.terms.filter((term) => term.academicYearId === yearId).length + 1,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      draft.terms.push(term);
      termId = term.id;
      audit(draft, 'term.create', 'term', term.id, `Created term ${term.name}.`);
    }
    if (!draft.terms.some((term) => term.id === termId)) {
      throw new Error('Choose or create a term.');
    }
    if (
      draft.classes.some(
        (cls) => cls.termId === termId && normalizedLabel(cls.name) === normalizedLabel(className),
      )
    ) {
      throw new Error(`A class named ${className} already exists in this term.`);
    }
    const cls: ClassGroup = {
      id: newId('class'),
      termId,
      name: className,
      level,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.classes.push(cls);
    draft.settings.activeClassId = cls.id;
    draft.settings.activeTermId = termId;
    draft.settings.activeAcademicYearId = yearId;
    audit(draft, 'class.create', 'class', cls.id, `Created class ${className}.`);
  });
}

export function addLearner(
  workspace: Workspace,
  classId: string,
  fullName: string,
  gender: 'boy' | 'girl',
  options: { admissionNumber?: string } = {},
): Workspace {
  if (!fullName.trim()) throw new Error('A learner needs a name.');
  if (gender !== 'boy' && gender !== 'girl') {
    throw new Error('Choose Boy or Girl before adding a learner.');
  }
  if (!workspace.classes.some((cls) => cls.id === classId)) throw new Error('Class not found.');
  let admissionNumber: string | undefined;
  if (options.admissionNumber !== undefined) {
    const issue = validateAdmissionNumberFormat(options.admissionNumber);
    if (issue) throw new Error(issue);
    admissionNumber = cleanAdmissionNumber(options.admissionNumber);
  }
  return mutate(workspace, (draft) => {
    const timestamp = nowIso();
    const id = newId('learner');
    if (admissionNumber) {
      const conflict = findAdmissionConflict(draft, admissionNumber, { classId, masterId: id });
      if (conflict) {
        throw new Error(
          `Admission number ${admissionNumber} is already used by ${conflict.fullName}.`,
        );
      }
    }
    const learner: Learner = {
      id,
      classId,
      fullName: fullName.trim().replace(/\s+/g, ' '),
      normalizedName: normalizeName(fullName),
      masterId: id,
      ...(admissionNumber ? { admissionNumber } : {}),
      gender,
      status: 'active',
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.learners.push(learner);
    audit(
      draft,
      'learner.create',
      'learner',
      learner.id,
      `Added learner ${learner.fullName}${admissionNumber ? ` (admission ${admissionNumber})` : ''}.`,
    );
  });
}

export function updateLearner(
  workspace: Workspace,
  learnerId: string,
  patch: Partial<Pick<Learner, 'fullName' | 'status' | 'gender' | 'admissionNumber'>>,
): Workspace {
  return mutate(workspace, (draft) => {
    const learner = draft.learners.find((l) => l.id === learnerId);
    if (!learner) throw new Error('Learner not found.');
    if (patch.fullName !== undefined) {
      const trimmed = patch.fullName.trim().replace(/\s+/g, ' ');
      if (!trimmed) throw new Error('A learner needs a name.');
      learner.fullName = trimmed;
      learner.normalizedName = normalizeName(trimmed);
    }
    if (patch.admissionNumber !== undefined) {
      const issue = validateAdmissionNumberFormat(patch.admissionNumber);
      if (issue) throw new Error(issue);
      const cleaned = cleanAdmissionNumber(patch.admissionNumber);
      const conflict = findAdmissionConflict(draft, cleaned, {
        excludeLearnerId: learner.id,
        masterId: learnerMasterId(learner),
        classId: learner.classId,
      });
      if (conflict) {
        throw new Error(`Admission number ${cleaned} is already used by ${conflict.fullName}.`);
      }
      learner.admissionNumber = cleaned;
    }
    if (patch.status) learner.status = patch.status;
    if (patch.gender) learner.gender = patch.gender;
    learner.updatedAt = nowIso();
    audit(draft, 'learner.update', 'learner', learner.id, `Updated learner ${learner.fullName}.`);
  });
}

function assertValidScheme(
  scheme: AssessmentScheme | undefined,
): asserts scheme is AssessmentScheme {
  if (!scheme) throw new Error('Choose a valid assessment scheme.');
  if (scheme.components.filter((component) => component.kind === 'exam').length !== 1) {
    throw new Error('An assessment scheme needs exactly one examination component.');
  }
  if (scheme.components.some((component) => !(component.max > 0))) {
    throw new Error('Every assessment component needs a maximum greater than zero.');
  }
  if (!(scheme.examScaleMax > 0)) throw new Error('The examination scale maximum is invalid.');
}

export interface AddSubjectOptions {
  code?: string;
  includeInOverall?: boolean;
  assignedToMe?: boolean;
}

export function addSubject(
  workspace: Workspace,
  classId: string,
  name: string,
  schemeId?: string,
  options: AddSubjectOptions = {},
): Workspace {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (!trimmed) throw new Error('Enter a subject name.');
  const cls = workspace.classes.find((item) => item.id === classId);
  if (!cls) throw new Error('Class not found.');
  const owopIssue = owopCreationError(cls.level, trimmed);
  if (owopIssue) throw new Error(owopIssue);
  if (
    workspace.subjects.some(
      (subject) =>
        subject.classId === classId && subject.name.trim().toLowerCase() === trimmed.toLowerCase(),
    )
  ) {
    throw new Error(`A subject named ${trimmed} already exists in this class and term.`);
  }
  const requestedCode = (options.code ?? '').trim().toUpperCase();
  if (requestedCode && !/^[A-Z0-9._-]{1,12}$/.test(requestedCode)) {
    throw new Error('Subject code must be 1 to 12 letters, numbers, dots, hyphens or underscores.');
  }
  const code =
    requestedCode ||
    trimmed
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 3)
      .toUpperCase() ||
    'SUB';
  if (
    workspace.subjects.some(
      (subject) => subject.classId === classId && subject.code.toUpperCase() === code,
    )
  ) {
    throw new Error(`A subject with code ${code} already exists in this class.`);
  }
  return mutate(workspace, (draft) => {
    const timestamp = nowIso();
    let scheme = draft.schemes.find((s) => s.id === schemeId);
    if (schemeId && !scheme) throw new Error('The chosen assessment scheme no longer exists.');
    if (scheme) assertValidScheme(scheme);
    if (!scheme) {
      const base = draft.schemes.find((s) => s.id === draft.settings.defaultSchemeId);
      assertValidScheme(base);
      scheme = {
        ...structuredClone(base),
        id: newId('scheme'),
        name: `${trimmed} scheme`,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      draft.schemes.push(scheme);
    }
    const subject: Subject = {
      id: newId('subject'),
      classId,
      name: trimmed,
      code,
      schemeId: scheme.id,
      includeInOverall: isOwopSubjectName(trimmed)
        ? cls.owopEnabled === true && (options.includeInOverall ?? true)
        : (options.includeInOverall ?? true),
      assignedToMe: options.assignedToMe ?? true,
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
      if (
        draft.subjects.some(
          (item) =>
            item.id !== subject.id &&
            item.classId === subject.classId &&
            item.name.trim().toLowerCase() === trimmed.toLowerCase(),
        )
      ) {
        throw new Error(`A subject named ${trimmed} already exists in this class and term.`);
      }
      subject.name = trimmed;
      subject.code = trimmed.slice(0, 3).toUpperCase();
    }
    if (patch.assignedToMe !== undefined) subject.assignedToMe = patch.assignedToMe;
    if (patch.includeInOverall !== undefined) {
      const cls = draft.classes.find((item) => item.id === subject.classId);
      subject.includeInOverall =
        cls && isBasicOneToNine(cls.level) && isOwopSubjectName(subject.name)
          ? false
          : patch.includeInOverall;
    }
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

function assertAssessableSubject(workspace: Workspace, subject: Subject): void {
  const cls = workspace.classes.find((item) => item.id === subject.classId);
  if (cls && isBasicOneToNine(cls.level) && isOwopSubjectName(subject.name)) {
    throw new Error('Our World Our People (OWOP) is not assessed in Basic 1-9.');
  }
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
    assertAssessableSubject(draft, subject);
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
      assertAssessableSubject(draft, subject);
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

/** Records an official Order of Merit issue in the workspace audit trail. */
export function recordOrderOfMeritIssue(
  workspace: Workspace,
  input: { issueId: string; version: number; issueDate: string; reason?: string },
): Workspace {
  return mutate(workspace, (draft) => {
    audit(
      draft,
      'orderOfMerit.issue',
      'orderOfMerit',
      input.issueId,
      `Issued Order of Merit version ${input.version} dated ${input.issueDate}${input.reason ? ` (${input.reason})` : ''}.`,
    );
  });
}

export interface InterventionInput {
  classId: string;
  learnerId?: string;
  groupLabel?: string;
  subjectId?: string;
  topic: string;
  observedDifficulty: string;
  suggestedIntervention: string;
  actionTaken: string;
  startedAt: string;
  followUpAt: string;
  teacherNotes: string;
}

export function createIntervention(workspace: Workspace, input: InterventionInput): Workspace {
  return mutate(workspace, (draft) => {
    if (!input.learnerId && !input.groupLabel?.trim()) {
      throw new Error('Choose a learner or name the group.');
    }
    if (!input.topic.trim() || !input.observedDifficulty.trim()) {
      throw new Error('Record the topic and the observed difficulty.');
    }
    if (input.followUpAt < input.startedAt) {
      throw new Error('The follow-up date cannot be before the start date.');
    }
    const timestamp = nowIso();
    const intervention: Intervention = {
      id: newId('intervention'),
      classId: input.classId,
      learnerId: input.learnerId,
      groupLabel: input.groupLabel?.trim() || undefined,
      subjectId: input.subjectId,
      topic: input.topic.trim(),
      observedDifficulty: input.observedDifficulty.trim(),
      suggestedIntervention: input.suggestedIntervention.trim(),
      actionTaken: input.actionTaken.trim(),
      startedAt: input.startedAt,
      followUpAt: input.followUpAt,
      status: 'planned',
      improvementStatus: 'pending',
      teacherNotes: input.teacherNotes.trim(),
      subsequentPerformance: null,
      evidence: '',
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.interventions.push(intervention);
    audit(
      draft,
      'intervention.create',
      'intervention',
      intervention.id,
      `Recorded an intervention for ${intervention.topic}.`,
    );
  });
}

export function updateIntervention(
  workspace: Workspace,
  interventionId: string,
  patch: Partial<
    Pick<
      Intervention,
      | 'status'
      | 'improvementStatus'
      | 'actionTaken'
      | 'followUpAt'
      | 'teacherNotes'
      | 'subsequentPerformance'
      | 'evidence'
    >
  >,
): Workspace {
  return mutate(workspace, (draft) => {
    const intervention = draft.interventions.find((row) => row.id === interventionId);
    if (!intervention) throw new Error('Intervention not found.');
    const nextImprovement = patch.improvementStatus ?? intervention.improvementStatus;
    const nextPerformance =
      patch.subsequentPerformance !== undefined
        ? patch.subsequentPerformance
        : intervention.subsequentPerformance;
    const nextEvidence = patch.evidence?.trim() ?? intervention.evidence;
    if (nextImprovement === 'improved' && (nextPerformance === null || !nextEvidence)) {
      throw new Error(
        'An intervention cannot be marked improved without later performance evidence and a written note.',
      );
    }
    Object.assign(intervention, patch, { updatedAt: nowIso() });
    audit(
      draft,
      'intervention.update',
      'intervention',
      intervention.id,
      `Updated intervention ${intervention.topic}.`,
    );
  });
}

export function addObservation(
  workspace: Workspace,
  input: { classId: string; learnerId: string; subjectId?: string; note: string },
): Workspace {
  return mutate(workspace, (draft) => {
    if (!input.note.trim()) throw new Error('Write an observation.');
    const timestamp = nowIso();
    const observation: Observation = {
      id: newId('observation'),
      classId: input.classId,
      learnerId: input.learnerId,
      subjectId: input.subjectId,
      note: input.note.trim(),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    draft.observations.push(observation);
    audit(
      draft,
      'observation.create',
      'observation',
      observation.id,
      'Added a teacher observation.',
    );
  });
}

export function acknowledgeRiskIndicator(
  workspace: Workspace,
  input: {
    classId: string;
    learnerId: string;
    indicatorKey: string;
    status: RiskAcknowledgement['status'];
    note: string;
  },
): Workspace {
  return mutate(workspace, (draft) => {
    const existing = draft.riskAcknowledgements.find(
      (row) =>
        row.classId === input.classId &&
        row.learnerId === input.learnerId &&
        row.indicatorKey === input.indicatorKey,
    );
    if (existing) {
      existing.status = input.status;
      existing.note = input.note.trim();
      existing.updatedAt = nowIso();
    } else {
      draft.riskAcknowledgements.push({
        id: newId('risk'),
        classId: input.classId,
        learnerId: input.learnerId,
        indicatorKey: input.indicatorKey,
        status: input.status,
        note: input.note.trim(),
        updatedAt: nowIso(),
      });
    }
    audit(
      draft,
      'risk.acknowledge',
      'learner',
      input.learnerId,
      `Risk indicator ${input.indicatorKey}: ${input.status}.`,
    );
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
      ...(sourceClass.owopEnabled !== undefined ? { owopEnabled: sourceClass.owopEnabled } : {}),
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
        masterId: learner.masterId ?? learner.id,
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
        includeInOverall:
          isBasicOneToNine(cls.level) && isOwopSubjectName(subject.name)
            ? false
            : subject.includeInOverall,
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
