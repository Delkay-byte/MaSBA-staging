import type { Workspace } from '../domain/types';
import type { OutboxOperation } from './types';

/**
 * Client half of the bounded pull protocol.
 *
 * Pages are validated, assembled into a workspace and only then merged with
 * the local workspace. Pending outbox operations are never removed, and any
 * record they touch keeps its local value until the server acknowledges or
 * resolves it.
 */

export interface PullPage {
  snapshot: string;
  revision: number;
  group: string;
  pageIndex: number;
  next: string | null;
  done: boolean;
  meta?: {
    settings: {
      passThreshold: number | null;
      overallWeighting: string;
      strengthThreshold: number;
      supportThreshold: number;
      targetThreshold: number;
      lockTimeoutMinutes: number;
    };
  };
  structure?: {
    years: { id: string; name: string; createdAt: string; updatedAt: string }[];
    terms: {
      id: string;
      academicYearId: string;
      name: string;
      sequence: number;
      createdAt: string;
      updatedAt: string;
    }[];
    classes: {
      id: string;
      termId: string;
      name: string;
      level: string;
      owopEnabled?: boolean;
      createdAt: string;
      updatedAt: string;
    }[];
  };
  learners?: Workspace['learners'];
  schemes?: Workspace['schemes'];
  subjects?: (Workspace['subjects'][number] & { weight: number | null })[];
  marks?: {
    id: string;
    learnerId: string;
    subjectId: string;
    componentId: string;
    value: number | null;
    updatedAt: string;
  }[];
  finalizations?: Workspace['finalizations'][string][];
  interventions?: Workspace['interventions'];
  observations?: Workspace['observations'];
  riskAcknowledgements?: Workspace['riskAcknowledgements'];
  audits?: Workspace['audits'];
}

const GROUPS = new Set([
  'meta',
  'structure',
  'learners',
  'schemes',
  'subjects',
  'marks',
  'finalizations',
  'interventions',
  'observations',
  'risk',
  'audits',
]);

/** Rejects a repeated, out-of-order or malformed page before it is staged. */
export function validatePage(page: PullPage, expectedIndex: number): void {
  if (page.pageIndex !== expectedIndex) {
    throw new Error(
      `The download returned page ${page.pageIndex} but page ${expectedIndex} was expected. It will restart safely.`,
    );
  }
  if (!GROUPS.has(page.group)) throw new Error('The download returned an unknown section.');
  if (!page.snapshot || typeof page.revision !== 'number') {
    throw new Error('The download page is missing its snapshot identifier.');
  }
  if (!page.done && !page.next) throw new Error('The download page is missing its next cursor.');
  const arrays = [
    page.learners,
    page.schemes,
    page.subjects,
    page.marks,
    page.finalizations,
    page.interventions,
    page.observations,
    page.riskAcknowledgements,
    page.audits,
  ];
  for (const array of arrays) {
    if (array !== undefined && !Array.isArray(array)) {
      throw new Error('The download page has an invalid record list.');
    }
  }
}

export interface AssembleResult {
  workspace: Workspace;
  revision: number;
  snapshot: string;
  counts: Record<string, number>;
}

const epoch = new Date(0).toISOString();

/** Builds one workspace from validated pages. Duplicate IDs are rejected. */
export function assembleWorkspace(pages: PullPage[]): AssembleResult {
  if (pages.length === 0) throw new Error('No download pages were stored.');
  const last = pages[pages.length - 1];
  if (!last.done) throw new Error('The download is incomplete.');
  const counts: Record<string, number> = {};
  const once = <T>(kind: string, id: string, seen: Set<string>, value: T): T => {
    const key = `${kind}:${id}`;
    if (seen.has(key)) {
      throw new Error(`The download repeated a ${kind} record. It will restart safely.`);
    }
    seen.add(key);
    counts[kind] = (counts[kind] ?? 0) + 1;
    return value;
  };
  const seen = new Set<string>();
  const years: Workspace['academicYears'] = [];
  const terms: Workspace['terms'] = [];
  const classes: Workspace['classes'] = [];
  const learners: Workspace['learners'] = [];
  const subjects: Workspace['subjects'] = [];
  const schemes: Workspace['schemes'] = [];
  const marks: Workspace['marks'] = {};
  const finalizations: Workspace['finalizations'] = {};
  const interventions: Workspace['interventions'] = [];
  const observations: Workspace['observations'] = [];
  const riskAcknowledgements: Workspace['riskAcknowledgements'] = [];
  const audits: Workspace['audits'] = [];
  const weights: Record<string, number> = {};
  let settings: Workspace['settings'] | null = null;
  let updatedAt = epoch;

  const bump = (value: string | undefined) => {
    if (value && value > updatedAt) updatedAt = value;
  };

  for (const page of pages) {
    if (page.meta) {
      settings = page.meta.settings as unknown as Workspace['settings'];
    }
    for (const year of page.structure?.years ?? []) {
      years.push(once('year', year.id, seen, year));
      bump(year.updatedAt);
    }
    for (const term of page.structure?.terms ?? []) {
      terms.push(once('term', term.id, seen, term));
      bump(term.updatedAt);
    }
    for (const cls of page.structure?.classes ?? []) {
      classes.push(once('class', cls.id, seen, cls));
      bump(cls.updatedAt);
    }
    for (const learner of page.learners ?? []) {
      learners.push(once('learner', learner.id, seen, learner));
      bump(learner.updatedAt);
    }
    for (const scheme of page.schemes ?? []) {
      schemes.push(once('scheme', scheme.id, seen, scheme));
      bump(scheme.updatedAt);
    }
    for (const subject of page.subjects ?? []) {
      const { weight, ...record } = subject;
      if (weight !== null && weight !== undefined) weights[subject.id] = weight;
      subjects.push(once('subject', subject.id, seen, record));
      bump(subject.updatedAt);
    }
    for (const mark of page.marks ?? []) {
      if (marks[mark.id]) throw new Error('The download repeated a mark record.');
      marks[mark.id] = once('mark', mark.id, seen, {
        learnerId: mark.learnerId,
        subjectId: mark.subjectId,
        componentId: mark.componentId,
        value: mark.value,
        updatedAt: mark.updatedAt,
      });
      bump(mark.updatedAt);
    }
    for (const row of page.finalizations ?? []) {
      if (finalizations[row.id]) throw new Error('The download repeated a finalization record.');
      finalizations[row.id] = once('finalization', row.id, seen, row);
    }
    for (const row of page.interventions ?? []) {
      interventions.push(once('intervention', row.id, seen, row));
      bump(row.updatedAt);
    }
    for (const row of page.observations ?? []) {
      observations.push(once('observation', row.id, seen, row));
      bump(row.updatedAt);
    }
    for (const row of page.riskAcknowledgements ?? []) {
      riskAcknowledgements.push(once('risk', row.id, seen, row));
      bump(row.updatedAt);
    }
    for (const row of page.audits ?? []) {
      audits.push(once('audit', row.id, seen, row));
      bump(row.at);
    }
  }

  if (!settings) throw new Error('The download did not include workspace settings.');
  if (classes.length === 0 && learners.length > 0) {
    throw new Error('The download has learners without a class.');
  }
  const workspace: Workspace = {
    schemaVersion: 1,
    revision: last.revision,
    academicYears: years,
    terms,
    classes,
    learners,
    subjects,
    schemes,
    marks,
    finalizations,
    audits: audits.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 500),
    interventions,
    observations,
    riskAcknowledgements,
    settings: {
      ...settings,
      teacherName: '',
      schoolName: '',
      defaultSchemeId: schemes[0]?.id ?? null,
      declineThreshold: 5,
      activeAcademicYearId: years[0]?.id ?? null,
      activeTermId: terms[0]?.id ?? null,
      activeClassId: classes[0]?.id ?? null,
      subjectWeights: weights,
    },
    createdAt: epoch,
    updatedAt,
  };
  return { workspace, revision: last.revision, snapshot: last.snapshot, counts };
}

function protectedKeys(operations: OutboxOperation[]): Set<string> {
  const keys = new Set<string>();
  for (const operation of operations) {
    for (const change of operation.changes) keys.add(`${change.entityType}:${change.entityId}`);
  }
  return keys;
}

function mergeCollection<T extends { id: string; updatedAt?: string }>(
  local: T[],
  remote: T[],
  kind: string,
  keep: Set<string>,
  forceCloud: Set<string>,
  preserveLocalOnly = false,
): T[] {
  const localById = new Map(local.map((item) => [item.id, item]));
  const remoteById = new Map(remote.map((item) => [item.id, item]));
  const merged: T[] = [];
  for (const [id, item] of remoteById) {
    const mine = localById.get(id);
    const key = `${kind}:${id}`;
    if (
      mine &&
      !forceCloud.has(key) &&
      (keep.has(key) || (mine.updatedAt ?? '') > (item.updatedAt ?? ''))
    ) {
      merged.push(mine);
    } else {
      merged.push(item);
    }
  }
  for (const [id, item] of localById) {
    if (remoteById.has(id)) continue;
    // Keep a record the cloud no longer has only when pending work needs it,
    // unless the teacher explicitly chose the cloud copy for it.
    if ((keep.has(`${kind}:${id}`) || preserveLocalOnly) && !forceCloud.has(`${kind}:${id}`)) {
      merged.push(item);
    }
  }
  return merged;
}

function mergeRemoteSubjects(
  local: Workspace['subjects'],
  remote: Workspace['subjects'],
  keep: Set<string>,
  forceCloud: Set<string>,
  preserveLocalOnly: boolean,
): Workspace['subjects'] {
  if (!preserveLocalOnly) {
    return mergeCollection(local, remote, 'subject', keep, forceCloud);
  }
  const localById = new Map(local.map((item) => [item.id, item]));
  const remoteIds = new Set(remote.map((item) => item.id));
  const merged: Workspace['subjects'] = [];
  for (const item of remote) {
    const key = `subject:${item.id}`;
    const mine = localById.get(item.id);
    if (mine && keep.has(key) && !forceCloud.has(key)) merged.push(mine);
    else merged.push(item);
  }
  for (const item of local) {
    if (!remoteIds.has(item.id)) merged.push(item);
  }
  return merged;
}

/**
 * Cloud snapshot over local data, with two protections:
 * records named by a pending operation keep their local value, and a local
 * record newer than the cloud copy is not silently overwritten.
 * Both versions remain recoverable: the cloud copy stays on the server and the
 * local copy stays in the workspace and outbox until it is resolved.
 */
export function mergeRemoteWorkspace(
  local: Workspace,
  remote: Workspace,
  operations: OutboxOperation[],
  forceCloud: Set<string> = new Set(),
  options: { preserveLocalOnly?: boolean } = {},
): Workspace {
  const keep = protectedKeys(operations);
  const preserveLocalOnly = options.preserveLocalOnly === true;
  const marks: Workspace['marks'] = {};
  for (const [key, mark] of Object.entries(remote.marks)) {
    const mine = local.marks[key];
    marks[key] =
      mine &&
      !forceCloud.has(`mark:${key}`) &&
      (keep.has(`mark:${key}`) || mine.updatedAt > mark.updatedAt)
        ? mine
        : mark;
  }
  for (const [key, mark] of Object.entries(local.marks)) {
    if (
      !remote.marks[key] &&
      (keep.has(`mark:${key}`) || preserveLocalOnly) &&
      !forceCloud.has(`mark:${key}`)
    ) {
      marks[key] = mark;
    }
  }
  const finalizations: Workspace['finalizations'] = {};
  for (const [key, value] of Object.entries(remote.finalizations)) {
    finalizations[key] =
      keep.has(`finalization:${key}`) && !forceCloud.has(`finalization:${key}`)
        ? (local.finalizations[key] ?? value)
        : value;
  }
  for (const [key, value] of Object.entries(local.finalizations)) {
    if (
      !remote.finalizations[key] &&
      (keep.has(`finalization:${key}`) || preserveLocalOnly) &&
      !forceCloud.has(`finalization:${key}`)
    ) {
      finalizations[key] = value;
    }
  }

  const merged: Workspace = {
    ...remote,
    academicYears: mergeCollection(
      local.academicYears,
      remote.academicYears,
      'academicYear',
      keep,
      forceCloud,
      preserveLocalOnly,
    ),
    terms: mergeCollection(local.terms, remote.terms, 'term', keep, forceCloud, preserveLocalOnly),
    classes: mergeCollection(
      local.classes,
      remote.classes,
      'class',
      keep,
      forceCloud,
      preserveLocalOnly,
    ),
    learners: mergeCollection(
      local.learners,
      remote.learners,
      'learner',
      keep,
      forceCloud,
      preserveLocalOnly,
    ),
    // Server-assigned subject access (assignedToMe) is authoritative for a
    // shared class, so the cloud copy wins unless a pending operation keeps
    // the local record.
    subjects: mergeRemoteSubjects(
      local.subjects,
      remote.subjects,
      keep,
      forceCloud,
      preserveLocalOnly,
    ),
    schemes: mergeCollection(
      local.schemes,
      remote.schemes,
      'scheme',
      keep,
      forceCloud,
      preserveLocalOnly,
    ),
    interventions: mergeCollection(
      local.interventions,
      remote.interventions,
      'intervention',
      keep,
      forceCloud,
      preserveLocalOnly,
    ),
    observations: mergeCollection(
      local.observations,
      remote.observations,
      'observation',
      keep,
      forceCloud,
      preserveLocalOnly,
    ),
    riskAcknowledgements: mergeCollection(
      local.riskAcknowledgements,
      remote.riskAcknowledgements,
      'riskAcknowledgement',
      keep,
      forceCloud,
      preserveLocalOnly,
    ),
    marks,
    finalizations,
    settings: {
      ...remote.settings,
      // Identity and preferences are local. Cloud thresholds win.
      teacherName: local.settings.teacherName || remote.settings.teacherName,
      schoolName: local.settings.schoolName || remote.settings.schoolName,
      defaultSchemeId: remote.settings.defaultSchemeId ?? local.settings.defaultSchemeId ?? null,
      activeAcademicYearId: local.settings.activeAcademicYearId,
      activeTermId: local.settings.activeTermId,
      activeClassId: local.settings.activeClassId,
    },
    audits: (() => {
      const byId = new Map(local.audits.map((row) => [row.id, row]));
      for (const row of remote.audits) byId.set(row.id, row);
      return [...byId.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 500);
    })(),
  };
  // A kept mark must not point at a learner or subject that was dropped.
  for (const mark of Object.values(merged.marks)) {
    if (!merged.learners.some((learner) => learner.id === mark.learnerId)) {
      const mine = local.learners.find((learner) => learner.id === mark.learnerId);
      if (mine) merged.learners.push(mine);
    }
    if (!merged.subjects.some((subject) => subject.id === mark.subjectId)) {
      const mine = local.subjects.find((subject) => subject.id === mark.subjectId);
      if (mine) merged.subjects.push(mine);
    }
  }
  return merged;
}
