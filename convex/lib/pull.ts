import type { QueryCtx } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { appError } from './authz';

/**
 * Bounded workspace pull.
 *
 * The old `buildWorkspace` returned the whole workspace in one object. Its
 * `marks` field is a dynamic record keyed by mark ID, so a class with more than
 * 1024 marks produced "Object has too many fields (1334 > maximum 1024)".
 *
 * This protocol returns small pages of typed records instead. Each page has a
 * fixed set of fields and a bounded array, and the client walks an opaque token
 * chain until `done`. A snapshot signature (cloud revision, memberships, class
 * revisions and settings) is checked on every page; if anything changed, the
 * pull fails with SNAPSHOT_STALE and the client restarts safely instead of
 * applying a mixture of revisions.
 */

export const PAGE_SIZE = {
  structure: 50,
  learners: 100,
  schemes: 40,
  subjects: 100,
  marks: 100,
  finalizations: 100,
  interventions: 50,
  observations: 100,
  risk: 100,
  audits: 100,
} as const;

export type PullGroup =
  | 'meta'
  | 'structure'
  | 'learners'
  | 'schemes'
  | 'subjects'
  | 'marks'
  | 'finalizations'
  | 'interventions'
  | 'observations'
  | 'risk'
  | 'audits';

export interface PullToken {
  v: 1;
  /** Group to read. */
  g: PullGroup;
  /** Page counter, used by the client to reject repeats and gaps. */
  i: number;
  /** Class index in the snapshot's stable class order. */
  c?: number;
  /** Cursor for the membership/structure group. */
  sc?: string | null;
  /** Cursor for the current subject list inside the marks group. */
  subjCursor?: string | null;
  /** Subject client ID whose marks are being read. */
  sid?: string | null;
  /** Mark cursor. Null means start the subject. */
  mc?: string | null;
  /** Cursor for the current per-class collection. */
  cur?: string | null;
  /** Number of audit rows already returned, capped at 500. */
  ac?: number;
}

const GROUPS: PullGroup[] = [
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
];

export function encodeToken(token: PullToken): string {
  return JSON.stringify(token);
}

export function decodeToken(raw: string | null | undefined): PullToken | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    appError('INVALID_CURSOR', 'The pull cursor is not valid. Restart the download.');
  }
  const token = parsed as Partial<PullToken>;
  if (
    !token ||
    token.v !== 1 ||
    !token.g ||
    !GROUPS.includes(token.g) ||
    !Number.isInteger(token.i) ||
    (token.i ?? -1) < 0
  ) {
    appError('INVALID_CURSOR', 'The pull cursor is not valid. Restart the download.');
  }
  return token as PullToken;
}

/** 128-bit non-cryptographic fingerprint; used only for change detection. */
function fingerprint(value: string): string {
  const seeds = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  return seeds
    .map((seed) => {
      let hash = seed >>> 0;
      for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193) >>> 0;
      }
      return hash.toString(16).padStart(8, '0');
    })
    .join('');
}

export interface PullContext {
  revision: number;
  classes: Doc<'classes'>[];
  memberships: Doc<'classMemberships'>[];
  settings: Doc<'teacherSettings'> | null;
  snapshot: string;
}

export async function pullContext(
  ctx: QueryCtx,
  userId: Id<'users'>,
  clientId: string,
): Promise<PullContext> {
  const memberships = (
    await ctx.db
      .query('classMemberships')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .collect()
  ).filter((membership) => membership.status === 'active');
  const classes: Doc<'classes'>[] = [];
  for (const membership of memberships) {
    const cls = await ctx.db.get(membership.classId);
    if (cls) classes.push(cls);
  }
  classes.sort((a, b) => a.clientId.localeCompare(b.clientId));
  const settings = await ctx.db
    .query('teacherSettings')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .unique();
  const meta = await ctx.db
    .query('syncMetadata')
    .withIndex('by_userId_clientId', (q) => q.eq('userId', userId).eq('clientId', clientId))
    .unique();
  const revision = meta?.serverRevision ?? 0;
  const structure: string[] = [];
  for (const cls of classes) {
    const term = await ctx.db.get(cls.termId);
    const year = term ? await ctx.db.get(term.academicYearId) : null;
    structure.push(
      [cls.clientId, cls.revision, cls.termId, term?.updatedAt ?? '', year?.updatedAt ?? ''].join(
        ':',
      ),
    );
  }
  const snapshot = fingerprint(
    JSON.stringify({
      revision,
      settings: settings?.updatedAt ?? '',
      structure,
      memberships: memberships.map((row) => [
        row.classId,
        row.userId,
        row.role,
        row.status,
        row.updatedAt,
      ]),
    }),
  );
  return {
    revision,
    classes,
    memberships: memberships.sort((a, b) => a.classId.localeCompare(b.classId)),
    settings,
    snapshot,
  };
}

function firstToken(): PullToken {
  return { v: 1, g: 'meta', i: 0 };
}

function nextGroup(token: PullToken, classes: Doc<'classes'>[]): PullToken | null {
  const index = token.i + 1;
  switch (token.g) {
    case 'meta':
      return classes.length
        ? { v: 1, g: 'structure', i: index, sc: null }
        : { v: 1, g: 'audits', i: index, ac: 0 };
    case 'structure':
      return { v: 1, g: 'learners', i: index, c: 0, cur: null };
    case 'learners':
      return { v: 1, g: 'schemes', i: index, c: token.c, cur: null };
    case 'schemes':
      return { v: 1, g: 'subjects', i: index, c: token.c, cur: null };
    case 'subjects':
      return {
        v: 1,
        g: 'marks',
        i: index,
        c: token.c,
        subjCursor: null,
        sid: null,
        mc: null,
      };
    case 'marks':
      return { v: 1, g: 'finalizations', i: index, c: token.c, cur: null };
    case 'finalizations':
      return { v: 1, g: 'interventions', i: index, c: token.c, cur: null };
    case 'interventions':
      return { v: 1, g: 'observations', i: index, c: token.c, cur: null };
    case 'observations':
      return { v: 1, g: 'risk', i: index, c: token.c, cur: null };
    case 'risk':
      if ((token.c ?? 0) + 1 < classes.length) {
        return { v: 1, g: 'learners', i: index, c: (token.c ?? 0) + 1, cur: null };
      }
      return { v: 1, g: 'audits', i: index, ac: 0 };
    case 'audits':
    default:
      return null;
  }
}

function requireClass(classes: Doc<'classes'>[], index: number | undefined): Doc<'classes'> {
  if (index === undefined || index < 0 || index >= classes.length) {
    appError('INVALID_CURSOR', 'The pull cursor does not match this workspace. Restart.');
  }
  return classes[index];
}

export interface PullPage {
  snapshot: string;
  revision: number;
  group: PullGroup;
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
  learners?: {
    id: string;
    classId: string;
    fullName: string;
    normalizedName: string;
    admissionNumber?: string;
    masterId: string;
    gender: string;
    status: string;
    createdAt: string;
    updatedAt: string;
  }[];
  schemes?: {
    id: string;
    name: string;
    examScaleMax: number;
    components: { id: string; name: string; kind: string; max: number; order: number }[];
    createdAt: string;
    updatedAt: string;
  }[];
  subjects?: {
    id: string;
    classId: string;
    name: string;
    code: string;
    schemeId: string;
    includeInOverall: boolean;
    assignedToMe: boolean;
    teacherLabel: string;
    weight: number | null;
    createdAt: string;
    updatedAt: string;
  }[];
  marks?: {
    id: string;
    learnerId: string;
    subjectId: string;
    componentId: string;
    value: number | null;
    updatedAt: string;
  }[];
  finalizations?: {
    id: string;
    scope: string;
    subjectId?: string;
    classId: string;
    finalizedAt: string;
    finalizedBy: string;
    note: string;
    reopenedAt?: string;
    reopenedBy?: string;
  }[];
  interventions?: {
    id: string;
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
    status: string;
    improvementStatus: string;
    teacherNotes: string;
    subsequentPerformance?: number;
    evidence?: string;
    createdAt: string;
    updatedAt: string;
  }[];
  observations?: {
    id: string;
    classId: string;
    learnerId: string;
    subjectId?: string;
    note: string;
    createdAt: string;
    updatedAt: string;
  }[];
  riskAcknowledgements?: {
    id: string;
    classId: string;
    learnerId: string;
    indicatorKey: string;
    status: string;
    note: string;
    updatedAt: string;
  }[];
  audits?: {
    id: string;
    at: string;
    actor: string;
    action: string;
    entityType: string;
    entityId: string;
    summary: string;
  }[];
}

async function structurePage(
  ctx: QueryCtx,
  userId: Id<'users'>,
  token: PullToken,
): Promise<{ data: NonNullable<PullPage['structure']>; continueCursor: string; isDone: boolean }> {
  const page = await ctx.db
    .query('classMemberships')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .paginate({ numItems: PAGE_SIZE.structure, cursor: token.sc ?? null });
  const years = new Map<string, NonNullable<PullPage['structure']>['years'][number]>();
  const terms = new Map<string, NonNullable<PullPage['structure']>['terms'][number]>();
  const classes = new Map<string, NonNullable<PullPage['structure']>['classes'][number]>();
  for (const membership of page.page) {
    if (membership.status !== 'active') continue;
    const cls = await ctx.db.get(membership.classId);
    if (!cls) continue;
    const term = await ctx.db.get(cls.termId);
    const year = term ? await ctx.db.get(term.academicYearId) : null;
    if (term && year) {
      years.set(year.clientId, {
        id: year.clientId,
        name: year.name,
        createdAt: year.createdAt,
        updatedAt: year.updatedAt,
      });
      terms.set(term.clientId, {
        id: term.clientId,
        academicYearId: year.clientId,
        name: term.name,
        sequence: term.sequence,
        createdAt: term.createdAt,
        updatedAt: term.updatedAt,
      });
      classes.set(cls.clientId, {
        id: cls.clientId,
        termId: term.clientId,
        name: cls.name,
        level: cls.level,
        ...(cls.owopEnabled !== undefined ? { owopEnabled: cls.owopEnabled } : {}),
        createdAt: cls.createdAt,
        updatedAt: cls.updatedAt,
      });
    }
  }
  return {
    data: {
      years: [...years.values()],
      terms: [...terms.values()],
      classes: [...classes.values()],
    },
    continueCursor: page.continueCursor,
    isDone: page.isDone,
  };
}

/**
 * Reads one page. The caller already validated the snapshot.
 * Each branch uses an indexed, bounded query.
 */
export async function readPage(
  ctx: QueryCtx,
  userId: Id<'users'>,
  token: PullToken,
  classes: Doc<'classes'>[],
  settings: Doc<'teacherSettings'> | null,
  revision: number,
  snapshot: string,
): Promise<PullPage> {
  const base = { snapshot, revision, group: token.g, pageIndex: token.i, done: false };
  if (token.g === 'meta') {
    return {
      ...base,
      next: encodeToken(nextGroup(token, classes)!),
      meta: {
        settings: {
          passThreshold: settings?.passThreshold ?? null,
          overallWeighting: settings?.overallWeighting ?? 'equal',
          strengthThreshold: settings?.strengthThreshold ?? 70,
          supportThreshold: settings?.supportThreshold ?? 40,
          targetThreshold: settings?.targetThreshold ?? 60,
          lockTimeoutMinutes: settings?.lockTimeoutMinutes ?? 15,
        },
      },
    };
  }
  if (token.g === 'structure') {
    const page = await structurePage(ctx, userId, token);
    const next = page.isDone
      ? nextGroup(token, classes)
      : { ...token, i: token.i + 1, sc: page.continueCursor };
    return {
      ...base,
      next: next ? encodeToken(next) : null,
      done: next === null,
      structure: page.data,
    };
  }
  if (token.g === 'audits') {
    const page = await ctx.db
      .query('auditRecords')
      .withIndex('by_actorUserId', (q) => q.eq('actorUserId', userId))
      .paginate({ numItems: PAGE_SIZE.audits, cursor: token.cur ?? null });
    const returned = token.ac ?? 0;
    const remaining = Math.max(0, 500 - returned);
    const rows = page.page.slice(0, remaining).map((entry) => ({
      id: entry._id,
      at: entry.at,
      actor: 'teacher',
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      summary: entry.summary,
    }));
    const total = returned + rows.length;
    const done = page.isDone || total >= 500;
    const next = done ? null : { ...token, i: token.i + 1, cur: page.continueCursor, ac: total };
    return {
      ...base,
      next: next ? encodeToken(next) : null,
      done: next === null,
      audits: rows,
    };
  }

  const cls = requireClass(classes, token.c);
  if (token.g === 'learners') {
    const page = await ctx.db
      .query('learners')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .paginate({ numItems: PAGE_SIZE.learners, cursor: token.cur ?? null });
    const next = page.isDone
      ? nextGroup(token, classes)
      : { ...token, i: token.i + 1, cur: page.continueCursor };
    return {
      ...base,
      next: next ? encodeToken(next) : null,
      done: next === null,
      learners: page.page.map((learner) => ({
        id: learner.clientId,
        classId: cls.clientId,
        fullName: learner.fullName,
        normalizedName: learner.normalizedName,
        ...(learner.admissionNumber ? { admissionNumber: learner.admissionNumber } : {}),
        masterId: learner.masterId,
        ...(learner.admissionNumber ? { admissionNumber: learner.admissionNumber } : {}),
        gender: learner.gender,
        status: learner.status,
        createdAt: learner.createdAt,
        updatedAt: learner.updatedAt,
      })),
    };
  }
  if (token.g === 'schemes') {
    const page = await ctx.db
      .query('assessmentSchemes')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .paginate({ numItems: PAGE_SIZE.schemes, cursor: token.cur ?? null });
    const schemes: NonNullable<PullPage['schemes']> = [];
    for (const scheme of page.page) {
      const components = await ctx.db
        .query('assessmentComponents')
        .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
        .collect();
      schemes.push({
        id: scheme.clientId,
        name: scheme.name,
        examScaleMax: scheme.examScaleMax,
        components: components
          .sort((a, b) => a.order - b.order)
          .map((component) => ({
            id: component.clientId,
            name: component.name,
            kind: component.kind,
            max: component.max,
            order: component.order,
          })),
        createdAt: scheme.createdAt,
        updatedAt: scheme.updatedAt,
      });
    }
    const next = page.isDone
      ? nextGroup(token, classes)
      : { ...token, i: token.i + 1, cur: page.continueCursor };
    return { ...base, next: next ? encodeToken(next) : null, done: next === null, schemes };
  }
  if (token.g === 'subjects') {
    const page = await ctx.db
      .query('subjects')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .paginate({ numItems: PAGE_SIZE.subjects, cursor: token.cur ?? null });
    const subjects: NonNullable<PullPage['subjects']> = [];
    for (const subject of page.page) {
      const scheme = await ctx.db.get(subject.schemeId);
      const assignment = await ctx.db
        .query('teachingAssignments')
        .withIndex('by_subjectId_userId', (q) =>
          q.eq('subjectId', subject._id).eq('userId', userId),
        )
        .unique();
      subjects.push({
        id: subject.clientId,
        classId: cls.clientId,
        name: subject.name,
        code: subject.code,
        schemeId: scheme?.clientId ?? '',
        includeInOverall: subject.includeInOverall,
        assignedToMe: Boolean(assignment?.canEnterMarks),
        teacherLabel: subject.teacherLabel ?? '',
        weight: settings?.subjectWeights?.[subject.clientId] ?? null,
        createdAt: subject.createdAt,
        updatedAt: subject.updatedAt,
      });
    }
    const next = page.isDone
      ? nextGroup(token, classes)
      : { ...token, i: token.i + 1, cur: page.continueCursor };
    return { ...base, next: next ? encodeToken(next) : null, done: next === null, subjects };
  }
  if (token.g === 'marks') {
    // Convex allows one paginated query per function call, so selecting the
    // next subject and reading its marks happen on separate pages.
    if (!token.sid) {
      const subjectPage = await ctx.db
        .query('subjects')
        .withIndex('by_classId', (q) => q.eq('classId', cls._id))
        .paginate({ numItems: 1, cursor: token.subjCursor ?? null });
      if (subjectPage.page.length === 0) {
        const next = nextGroup(token, classes);
        return { ...base, next: next ? encodeToken(next) : null, done: next === null, marks: [] };
      }
      const next = {
        ...token,
        i: token.i + 1,
        sid: subjectPage.page[0].clientId,
        subjCursor: subjectPage.continueCursor,
        mc: null,
      };
      return { ...base, next: encodeToken(next), marks: [] };
    }
    const subject = await ctx.db
      .query('subjects')
      .withIndex('by_classId_clientId', (q) => q.eq('classId', cls._id).eq('clientId', token.sid!))
      .unique();
    if (!subject) {
      appError('SNAPSHOT_STALE', 'A subject changed during the download. Restarting is safe.');
    }
    const markPage = await ctx.db
      .query('marks')
      .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
      .paginate({ numItems: PAGE_SIZE.marks, cursor: token.mc ?? null });
    const marks: NonNullable<PullPage['marks']> = [];
    for (const mark of markPage.page) {
      const learner = await ctx.db.get(mark.learnerId);
      const component = await ctx.db.get(mark.componentId);
      if (!learner || !component) continue;
      marks.push({
        id: mark.clientId,
        learnerId: learner.clientId,
        subjectId: subject.clientId,
        componentId: component.clientId,
        value: mark.value,
        updatedAt: mark.updatedAt,
      });
    }
    const next = markPage.isDone
      ? { ...token, i: token.i + 1, sid: null, mc: null }
      : { ...token, i: token.i + 1, mc: markPage.continueCursor };
    return { ...base, next: encodeToken(next), marks };
  }
  if (token.g === 'finalizations') {
    const page = await ctx.db
      .query('finalizations')
      .withIndex('by_classId_scope', (q) => q.eq('classId', cls._id))
      .paginate({ numItems: PAGE_SIZE.finalizations, cursor: token.cur ?? null });
    const rows: NonNullable<PullPage['finalizations']> = [];
    for (const finalization of page.page) {
      const subject = finalization.subjectId ? await ctx.db.get(finalization.subjectId) : null;
      rows.push({
        id: finalization.clientId,
        scope: finalization.scope,
        subjectId: subject?.clientId,
        classId: cls.clientId,
        finalizedAt: finalization.finalizedAt,
        finalizedBy: 'teacher',
        note: finalization.note ?? '',
        reopenedAt: finalization.reopenedAt,
        reopenedBy: finalization.reopenedAt ? 'teacher' : undefined,
      });
    }
    const next = page.isDone
      ? nextGroup(token, classes)
      : { ...token, i: token.i + 1, cur: page.continueCursor };
    return {
      ...base,
      next: next ? encodeToken(next) : null,
      done: next === null,
      finalizations: rows,
    };
  }
  if (token.g === 'interventions') {
    const page = await ctx.db
      .query('interventions')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .paginate({ numItems: PAGE_SIZE.interventions, cursor: token.cur ?? null });
    const rows: NonNullable<PullPage['interventions']> = [];
    for (const intervention of page.page) {
      const learner = intervention.learnerId ? await ctx.db.get(intervention.learnerId) : null;
      const subject = intervention.subjectId ? await ctx.db.get(intervention.subjectId) : null;
      rows.push({
        id: intervention.clientId,
        classId: cls.clientId,
        learnerId: learner?.clientId,
        groupLabel: intervention.groupLabel,
        subjectId: subject?.clientId,
        topic: intervention.topic,
        observedDifficulty: intervention.observedDifficulty,
        suggestedIntervention: intervention.suggestedIntervention,
        actionTaken: intervention.actionTaken,
        startedAt: intervention.startedAt,
        followUpAt: intervention.followUpAt,
        status: intervention.status,
        improvementStatus: intervention.improvementStatus,
        teacherNotes: intervention.teacherNotes,
        subsequentPerformance: intervention.subsequentPerformance ?? undefined,
        evidence: intervention.evidence,
        createdAt: intervention.createdAt,
        updatedAt: intervention.updatedAt,
      });
    }
    const next = page.isDone
      ? nextGroup(token, classes)
      : { ...token, i: token.i + 1, cur: page.continueCursor };
    return {
      ...base,
      next: next ? encodeToken(next) : null,
      done: next === null,
      interventions: rows,
    };
  }
  if (token.g === 'observations') {
    const page = await ctx.db
      .query('observations')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .paginate({ numItems: PAGE_SIZE.observations, cursor: token.cur ?? null });
    const rows: NonNullable<PullPage['observations']> = [];
    for (const observation of page.page) {
      const learner = await ctx.db.get(observation.learnerId);
      const subject = observation.subjectId ? await ctx.db.get(observation.subjectId) : null;
      if (!learner) continue;
      rows.push({
        id: observation.clientId,
        classId: cls.clientId,
        learnerId: learner.clientId,
        subjectId: subject?.clientId,
        note: observation.note,
        createdAt: observation.createdAt,
        updatedAt: observation.updatedAt,
      });
    }
    const next = page.isDone
      ? nextGroup(token, classes)
      : { ...token, i: token.i + 1, cur: page.continueCursor };
    return {
      ...base,
      next: next ? encodeToken(next) : null,
      done: next === null,
      observations: rows,
    };
  }
  if (token.g === 'risk') {
    const page = await ctx.db
      .query('riskAcknowledgements')
      .withIndex('by_classId_learnerId_indicatorKey', (q) => q.eq('classId', cls._id))
      .paginate({ numItems: PAGE_SIZE.risk, cursor: token.cur ?? null });
    const rows: NonNullable<PullPage['riskAcknowledgements']> = [];
    for (const risk of page.page) {
      const learner = await ctx.db.get(risk.learnerId);
      if (!learner) continue;
      rows.push({
        id: risk.clientId,
        classId: cls.clientId,
        learnerId: learner.clientId,
        indicatorKey: risk.indicatorKey,
        status: risk.status,
        note: risk.note,
        updatedAt: risk.updatedAt,
      });
    }
    const next = page.isDone
      ? nextGroup(token, classes)
      : { ...token, i: token.i + 1, cur: page.continueCursor };
    return {
      ...base,
      next: next ? encodeToken(next) : null,
      done: next === null,
      riskAcknowledgements: rows,
    };
  }
  return { ...base, next: null, done: true };
}

export function firstPageToken(): PullToken {
  return firstToken();
}
