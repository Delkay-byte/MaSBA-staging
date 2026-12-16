import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  Download,
  ListChecks,
  Pencil,
  Save,
  Search,
  Table2,
  Trash2,
  Undo2,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, EmptyState } from '../components/ui';
import { useActiveContext } from '../app/selectors';
import {
  computeSubjectResults,
  isAssignedToMe,
  schemeById,
  subjectCompletion,
} from '../domain/assessment';
import { setMark, setMarksBulk, type BulkMark } from '../data/actions';
import { formatNumber, positionLabel } from '../lib/format';
import { downloadTextFile, safeFilename, toCsv } from '../domain/csv';
import { markKey } from '../domain/types';
import {
  deleteDraft,
  deleteDrafts,
  draftKeyFor,
  legacyDraftKey,
  readDrafts,
  saveDraft,
  type CellDraft,
} from '../offline/drafts';
import { enqueueCollabOperations } from '../offline/offlineDb';
import type { CollabOutboxRecord } from '../offline/types';
import { buildDraftBatch, cellIdentity, parseMarkInput } from '../domain/studentEntry';
import { SharedClassPanel } from '../components/SharedClassPanel';
import { StudentEntryModal } from '../components/StudentEntryModal';
import { useClassAccess } from '../app/access';
import { useSync, useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import { useToast } from '../app/hooks';

type Draft = CellDraft;

function useIsPhone(): boolean {
  const [isPhone, setIsPhone] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches,
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia('(max-width: 760px)');
    const update = () => setIsPhone(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return isPhone;
}

export function MarksEntryPage() {
  const state = useWorkspaceState();
  const { workspace } = state;
  const store = useWorkspaceStore();
  const toast = useToast();
  const { collab, collabState } = useSync();
  const isPhone = useIsPhone();
  const context = useActiveContext();
  const access = useClassAccess(context.cls?.id ?? null);
  const allSubjects = context.subjects;
  const mySubjects = useMemo(() => allSubjects.filter(isAssignedToMe), [allSubjects]);
  const [subjectScope, setSubjectScope] = useState<'mine' | 'all'>('mine');
  const subjects = subjectScope === 'mine' ? mySubjects : allSubjects;
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(
    subjects[0]?.id ?? null,
  );
  const [query, setQuery] = useState('');
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [entryIndex, setEntryIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const draftWrites = useRef<Promise<void>>(Promise.resolve());
  const touchedDraftKeys = useRef<Set<string>>(new Set());
  const touchDrafts = (...keys: string[]) => {
    for (const key of keys) touchedDraftKeys.current.add(key);
  };

  useEffect(() => {
    let active = true;
    void readDrafts()
      .then((restored) => {
        if (!active) return;
        // Restored drafts must never overwrite values typed while the read was
        // in flight, and a draft committed/discarded in this session must not
        // be resurrected by a stale read.
        setDrafts((current) => {
          const next: Record<string, Draft> = { ...restored };
          for (const key of touchedDraftKeys.current) {
            if (key in current) next[key] = current[key];
            else delete next[key];
          }
          for (const [key, draft] of Object.entries(current)) next[key] = draft;
          return next;
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const subject = subjects.find((s) => s.id === selectedSubjectId) ?? subjects[0] ?? null;
  const scheme = subject ? schemeById(workspace, subject.schemeId) : undefined;
  const components = useMemo(
    () => (scheme ? [...scheme.components].sort((a, b) => a.order - b.order) : []),
    [scheme],
  );
  const results = useMemo(
    () => (subject ? computeSubjectResults(workspace, subject.id) : []),
    [workspace, subject],
  );
  const resultByLearner = useMemo(
    () => new Map(results.map((result) => [result.learnerId, result])),
    [results],
  );
  const completion = useMemo(
    () => (subject ? subjectCompletion(workspace, subject.id) : null),
    [workspace, subject],
  );
  const learners = useMemo(
    () =>
      context.learners.filter((learner) =>
        learner.fullName.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [context.learners, query],
  );
  useEffect(() => {
    if (subjects.length > 0 && !subjects.some((s) => s.id === selectedSubjectId)) {
      setSelectedSubjectId(subjects[0]!.id);
    }
  }, [subjects, selectedSubjectId]);

  const keyFor = (learnerId: string, componentId: string): string => {
    if (!subject) return `${learnerId}:${componentId}`;
    return draftKeyFor(cellIdentity(workspace, subject, learnerId, componentId));
  };
  const legacyKeyFor = (learnerId: string, componentId: string) =>
    legacyDraftKey(learnerId, componentId);
  const draftFor = (learnerId: string, componentId: string): Draft | undefined => {
    const stable = drafts[keyFor(learnerId, componentId)];
    if (stable) return stable;
    return drafts[legacyKeyFor(learnerId, componentId)];
  };
  const subjectDraftKeys = useMemo(() => {
    if (!subject) return [] as string[];
    const keys: string[] = [];
    const stableSuffix = `::${subject.id}::`;
    for (const key of Object.keys(drafts)) {
      if (key.split('::').length === 5) {
        if (key.includes(stableSuffix)) keys.push(key);
      } else if (components.some((c) => key.endsWith(`:${c.id}`))) {
        const learnerId = key.slice(0, key.lastIndexOf(':'));
        if (context.learners.some((learner) => learner.id === learnerId)) keys.push(key);
      }
    }
    return keys;
  }, [drafts, subject, components, context.learners]);
  const draftCount = subjectDraftKeys.length;

  const persistDraft = (key: string, draft: Draft) => {
    draftWrites.current = draftWrites.current
      .catch(() => undefined)
      .then(() => saveDraft(key, draft))
      .catch(() => undefined);
    return draftWrites.current;
  };

  const setDraftValue = (learnerId: string, componentId: string, value: string) => {
    if (!subject) return;
    const component = components.find((c) => c.id === componentId);
    if (!component) return;
    const key = keyFor(learnerId, componentId);
    const legacy = legacyKeyFor(learnerId, componentId);
    touchDrafts(key, legacy);
    const parsed = parseMarkInput(value, component.max);
    const error = value.trim() !== '' && !parsed.ok ? parsed.message : undefined;
    const draft: Draft = {
      value,
      error,
      ...cellIdentity(workspace, subject, learnerId, componentId),
      updatedAt: new Date().toISOString(),
    };
    setDrafts((current) => {
      const next = { ...current, [key]: draft };
      const legacy = legacyKeyFor(learnerId, componentId);
      if (legacy !== key && next[legacy]) {
        delete next[legacy];
        void deleteDraft(legacy);
      }
      return next;
    });
    void persistDraft(key, draft);
  };

  /**
   * Commits valid drafts for one learner or the whole subject. Invalid drafts
   * stay stored and visible; valid marks are written to the local marks store
   * and (in cloud mode) their single-record operations are made durable in
   * one IndexedDB transaction before drafts are cleared.
   */
  const commitDrafts = async (
    filter: { learnerId?: string } = {},
  ): Promise<{ committed: number; invalid: number; unchanged: number }> => {
    if (!subject || !scheme) return { committed: 0, invalid: 0, unchanged: 0 };
    const targetLearners = filter.learnerId
      ? context.learners.filter((learner) => learner.id === filter.learnerId)
      : context.learners;
    const normalized: Record<string, Draft> = {};
    for (const learner of targetLearners) {
      for (const component of components) {
        const draft = draftFor(learner.id, component.id);
        if (draft) normalized[keyFor(learner.id, component.id)] = draft;
      }
    }
    const batch = buildDraftBatch({
      workspace,
      subjectId: subject.id,
      components,
      learners: targetLearners,
      drafts: normalized,
      keyFor,
    });
    if (batch.invalid.length > 0) {
      setDrafts((current) => {
        const next = { ...current };
        for (const invalid of batch.invalid) {
          const key = keyFor(invalid.learnerId, invalid.componentId);
          touchDrafts(key);
          const draft = next[key] ?? normalized[key];
          if (draft) next[key] = { ...draft, error: invalid.message };
        }
        return next;
      });
    }
    if (batch.valid.length === 0 && batch.unchanged.length === 0) {
      return { committed: 0, invalid: batch.invalid.length, unchanged: 0 };
    }
    const clearKeys: string[] = [];
    for (const item of [...batch.valid, ...batch.unchanged]) {
      clearKeys.push(keyFor(item.learnerId, item.componentId));
      const legacy = legacyKeyFor(item.learnerId, item.componentId);
      if (normalized[legacy]) clearKeys.push(legacy);
    }
    touchDrafts(...clearKeys);
    if (batch.valid.length === 0) {
      // Drafts that equal the stored marks need no write; just clear them.
      const unique = [...new Set(clearKeys)];
      await deleteDrafts(unique).catch(() => undefined);
      setDrafts((current) => {
        const next = { ...current };
        for (const key of unique) delete next[key];
        return next;
      });
      return { committed: 0, invalid: batch.invalid.length, unchanged: batch.unchanged.length };
    }
    const now = new Date().toISOString();
    const outboxRecords: CollabOutboxRecord[] = [];
    const operationIdsByDraftKey = new Map<string, string>();
    if (collab.getState().status !== 'local-only') {
      for (const mark of batch.valid) {
        const key = keyFor(mark.learnerId, mark.componentId);
        const draft = normalized[key];
        const operationId = draft?.pendingOperationId ?? crypto.randomUUID();
        operationIdsByDraftKey.set(key, operationId);
        if (draft && draft.pendingOperationId !== operationId) {
          touchDrafts(key);
          const reserved: Draft = { ...draft, pendingOperationId: operationId };
          await saveDraft(key, reserved);
          setDrafts((current) => ({ ...current, [key]: reserved }));
        }
        const stored = workspace.marks[markKey(subject.id, mark.learnerId, mark.componentId)];
        outboxRecords.push({
          operationId,
          status: 'pending',
          retryCount: 0,
          createdAt: now,
          updatedAt: now,
          payload: {
            entityType: 'mark',
            operationId,
            classId: subject.classId,
            entityId: markKey(subject.id, mark.learnerId, mark.componentId),
            action: 'upsert',
            subjectClientId: subject.id,
            learnerClientId: mark.learnerId,
            componentClientId: mark.componentId,
            value: mark.value,
            baseValue: stored?.value ?? null,
          },
        });
      }
      try {
        await enqueueCollabOperations(outboxRecords);
      } catch (error) {
        toast(
          error instanceof Error
            ? `Could not queue these marks for syncing: ${error.message}`
            : 'Could not queue these marks for syncing. Your entries are still saved as drafts.',
          'error',
        );
        return { committed: 0, invalid: batch.invalid.length, unchanged: 0 };
      }
    }
    try {
      store.update((current) => setMarksBulk(current, batch.valid), {
        undoable: true,
        skipSyncPlanning: true,
      });
      await store.flush();
      if (store.getState().status !== 'saved') {
        throw new Error(
          store.getState().message ??
            'The marks are in memory but device storage has not confirmed the save yet.',
        );
      }
    } catch (error) {
      // The outbox rows stay durable so the queued changes are not lost; the
      // drafts stay too, so the teacher can retry safely with the same IDs.
      toast(
        error instanceof Error
          ? error.message
          : 'Could not save these marks on this device. Your drafts are kept.',
        'error',
      );
      return { committed: 0, invalid: batch.invalid.length, unchanged: 0 };
    }
    await deleteDrafts([...new Set(clearKeys)]).catch(() => undefined);
    setDrafts((current) => {
      const next = { ...current };
      for (const key of clearKeys) delete next[key];
      return next;
    });
    // Ask the collaboration engine to send the durable operations.
    void collab.syncNow().catch(() => undefined);
    return {
      committed: batch.valid.length,
      invalid: batch.invalid.length,
      unchanged: batch.unchanged.length,
    };
  };

  const discardSubjectDrafts = async () => {
    if (draftCount === 0) return;
    if (
      !window.confirm(
        `Discard ${draftCount} unfinished mark draft(s) for ${subject?.name ?? 'this subject'}? Marks already saved are not affected. This cannot be undone.`,
      )
    ) {
      return;
    }
    touchDrafts(...subjectDraftKeys);
    await deleteDrafts(subjectDraftKeys).catch(() => undefined);
    setDrafts((current) => {
      const next = { ...current };
      for (const key of subjectDraftKeys) delete next[key];
      return next;
    });
    toast('Unfinished drafts discarded.', 'success');
  };

  const draftCountForLearner = (learnerId: string): number =>
    components.filter((component) => draftFor(learnerId, component.id)).length;

  const resumeUnfinished = () => {
    const index = context.learners.findIndex((learner) => draftCountForLearner(learner.id) > 0);
    if (index >= 0) setEntryIndex(index);
  };

  const cloudStatus = (() => {
    if (collabState.status === 'local-only') {
      return 'Saved on this device. Cloud sync is not configured in this build.';
    }
    switch (collabState.status) {
      case 'pending':
        return 'Saved on this device · waiting to sync to school records';
      case 'syncing':
        return 'Saved on this device · syncing to school records';
      case 'synced':
      case 'idle':
        return 'Saved on this device · no changes waiting to sync';
      case 'offline':
        return 'Saved on this device · offline, will sync when connected';
      case 'auth-required':
        return 'Saved on this device · permission required (sign in again to sync)';
      case 'conflict':
      case 'error':
        return 'Saved on this device · needs attention in Cloud Sync';
      default:
        return 'Saved on this device';
    }
  })();

  const overallFinalization = context.cls
    ? workspace.finalizations[`final_overall_${context.cls.id}`]
    : undefined;
  const subjectFinalization = subject
    ? workspace.finalizations[`final_subject_${subject.id}`]
    : undefined;
  const lockReason =
    overallFinalization && !overallFinalization.reopenedAt
      ? 'Overall results for this class are finalized.'
      : subjectFinalization && !subjectFinalization.reopenedAt
        ? 'Results for this subject are finalized.'
        : null;
  const locked = lockReason !== null;
  if (!context.cls) {
    return (
      <>
        <PageHeader
          title="Marks Entry"
          subtitle="Enter marks quickly, with automatic totals and positions."
        />
        <EmptyState
          icon={<Table2 size={22} />}
          title="No class selected"
          description="Create or select a class before entering marks."
          action={
            <Link className="btn btn-primary" to="/classes">
              Set up a class
            </Link>
          }
        />
      </>
    );
  }
  if (!subject || !scheme) {
    const noAssignedSubjects =
      subjectScope === 'mine' && allSubjects.length > 0 && mySubjects.length === 0;
    return (
      <>
        <PageHeader title="Marks Entry" subtitle={context.cls.name} />
        {noAssignedSubjects ? (
          <EmptyState
            icon={<Table2 size={22} />}
            title="No subjects assigned to you yet"
            description="The Class Teacher has not assigned a subject to your account in this class yet. You can view the class, but marks stay read-only until a subject is assigned."
            action={
              <button className="btn" type="button" onClick={() => setSubjectScope('all')}>
                View all subjects (read-only)
              </button>
            }
          />
        ) : (
          <EmptyState
            icon={<Table2 size={22} />}
            title="No subjects in this class"
            description="Add a subject or import a workbook to start entering marks."
            action={
              <Link className="btn btn-primary" to="/import">
                Import workbook
              </Link>
            }
          />
        )}
      </>
    );
  }

  const subjectBlockedReason = access.editBlockReason(subject);
  const editable = !locked && !subjectBlockedReason;
  const entryLearner = entryIndex !== null ? (context.learners[entryIndex] ?? null) : null;

  const focusCell = (rowIndex: number, columnIndex: number) => {
    const learner = learners[rowIndex];
    const component = components[columnIndex];
    if (!learner || !component) return;
    inputs.current.get(`${learner.id}:${component.id}`)?.focus();
    inputs.current.get(`${learner.id}:${component.id}`)?.select();
  };
  const currentValue = (learnerId: string, componentId: string): string => {
    const draft = draftFor(learnerId, componentId);
    if (draft) return draft.value;
    const entry = workspace.marks[markKey(subject.id, learnerId, componentId)];
    return entry?.value === null || entry?.value === undefined ? '' : String(entry.value);
  };
  const commitCell = (learnerId: string, componentId: string): boolean => {
    if (!editable) {
      if (subjectBlockedReason) toast(subjectBlockedReason, 'warning');
      return false;
    }
    const key = keyFor(learnerId, componentId);
    const legacy = legacyKeyFor(learnerId, componentId);
    touchDrafts(key, legacy);
    const draft = draftFor(learnerId, componentId);
    if (!draft) return true;
    const component = components.find((c) => c.id === componentId);
    if (!component) return true;
    const parsed = parseMarkInput(draft.value, component.max);
    if (!parsed.ok) {
      setDrafts((current) => {
        const next = { ...current, [key]: { ...draft, error: parsed.message } };
        if (legacy !== key) delete next[legacy];
        return next;
      });
      void persistDraft(key, { ...draft, error: parsed.message });
      toast(`${component.name}: ${parsed.message}`, 'error');
      return false;
    }
    try {
      store.update(
        (current) => setMark(current, subject.id, learnerId, componentId, parsed.value),
        { undoable: true },
      );
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not save this mark.', 'error');
      return false;
    }
    setDrafts((current) => {
      const next = { ...current };
      delete next[key];
      if (legacy !== key) delete next[legacy];
      return next;
    });
    void deleteDraft(key);
    if (legacy !== key) void deleteDraft(legacy);
    return true;
  };
  const onKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement>,
    rowIndex: number,
    columnIndex: number,
  ) => {
    const learner = learners[rowIndex];
    const component = components[columnIndex];
    if (!learner || !component) return;
    const key = keyFor(learner.id, component.id);
    const legacy = legacyKeyFor(learner.id, component.id);
    if (event.key === 'Escape') {
      event.preventDefault();
      touchDrafts(key, legacy);
      setDrafts((current) => {
        const next = { ...current };
        delete next[key];
        delete next[legacy];
        return next;
      });
      void deleteDraft(key);
      void deleteDraft(legacy);
      event.currentTarget.blur();
      return;
    }
    if (event.key === 'Enter' || event.key === 'ArrowDown') {
      event.preventDefault();
      commitCell(learner.id, component.id);
      focusCell(Math.min(rowIndex + 1, learners.length - 1), columnIndex);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      commitCell(learner.id, component.id);
      focusCell(Math.max(rowIndex - 1, 0), columnIndex);
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      commitCell(learner.id, component.id);
      if (event.shiftKey) {
        if (columnIndex > 0) focusCell(rowIndex, columnIndex - 1);
        else if (rowIndex > 0) focusCell(rowIndex - 1, components.length - 1);
      } else if (columnIndex < components.length - 1) {
        focusCell(rowIndex, columnIndex + 1);
      } else if (rowIndex < learners.length - 1) {
        focusCell(rowIndex + 1, 0);
      }
      return;
    }
    const input = event.currentTarget;
    if (event.key === 'ArrowRight' && input.selectionStart === input.value.length) {
      commitCell(learner.id, component.id);
      focusCell(rowIndex, Math.min(columnIndex + 1, components.length - 1));
    }
    if (event.key === 'ArrowLeft' && input.selectionStart === 0) {
      commitCell(learner.id, component.id);
      focusCell(rowIndex, Math.max(columnIndex - 1, 0));
    }
  };
  const onPaste = (
    event: React.ClipboardEvent<HTMLInputElement>,
    rowIndex: number,
    columnIndex: number,
  ) => {
    if (!editable) return;
    const text = event.clipboardData.getData('text/plain');
    if (!text || !/[\t\n]/.test(text)) return; // Single value: normal paste.
    event.preventDefault();
    const rows = text
      .replace(/\r/g, '')
      .split('\n')
      .filter((line, index, all) => line !== '' || index < all.length - 1);
    const separator = text.includes('\t') ? '\t' : ',';
    const matrix = rows.map((line) => line.split(separator));
    const bulk: BulkMark[] = [];
    const rejected: string[] = [];
    const invalidDrafts: Record<string, Draft> = {};
    matrix.forEach((cells, rowOffset) => {
      const learner = learners[rowIndex + rowOffset];
      if (!learner) return;
      cells.forEach((cell, columnOffset) => {
        const component = components[columnIndex + columnOffset];
        if (!component) return;
        const parsed = parseMarkInput(cell, component.max);
        if (!parsed.ok) {
          rejected.push(`${learner.fullName} · ${component.name}: ${parsed.message}`);
          invalidDrafts[keyFor(learner.id, component.id)] = {
            value: cell,
            error: parsed.message,
            ...cellIdentity(workspace, subject, learner.id, component.id),
            updatedAt: new Date().toISOString(),
          };
          return;
        }
        bulk.push({
          subjectId: subject.id,
          learnerId: learner.id,
          componentId: component.id,
          value: parsed.value,
        });
      });
    });
    if (bulk.length) {
      store.update((current) => setMarksBulk(current, bulk), { undoable: true });
      toast(`${bulk.length} mark(s) pasted.`, 'success');
    }
    if (rejected.length) {
      touchDrafts(...Object.keys(invalidDrafts));
      setDrafts((current) => ({ ...current, ...invalidDrafts }));
      void Promise.all(
        Object.entries(invalidDrafts).map(([draftKey, draft]) => saveDraft(draftKey, draft)),
      );
      toast(`${rejected.length} value(s) rejected. Check the highlighted cells.`, 'warning');
    }
  };
  const exportSubject = () => {
    const csv = toCsv(
      [
        'Learner ID',
        'Student name',
        ...components.map((c) => `${c.name} (/${c.max})`),
        'CA total',
        'Exam raw',
        'Exam scaled',
        'Total',
        'Position',
      ],
      learners.map((learner) => {
        const result = resultByLearner.get(learner.id);
        return [
          learner.id,
          learner.fullName,
          ...components.map((component) => {
            const entry = workspace.marks[markKey(subject.id, learner.id, component.id)];
            return entry?.value ?? '';
          }),
          result?.caTotal ?? '',
          result?.examRaw ?? '',
          result?.examScaled ?? '',
          result?.total ?? '',
          result?.finalPosition ?? result?.provisionalPosition ?? '',
        ];
      }),
    );
    downloadTextFile(`${safeFilename(`MaSBA ${context.cls!.name} ${subject.name}`)}.csv`, csv);
  };
  const statusLabel = {
    loading: 'Loading',
    ready: 'Saved on device',
    pending: 'Waiting to synchronise',
    saving: 'Saving to device',
    saved: 'Saved on device',
    offline: 'Saved on device · offline',
    error: 'Local save failed',
    conflict: 'Conflict requires attention',
    'auth-required': 'Sign in to synchronise',
  }[state.status];

  const openEntryFor = (learnerId: string) => {
    const index = context.learners.findIndex((learner) => learner.id === learnerId);
    if (index >= 0) setEntryIndex(index);
  };

  const saveAll = async () => {
    setBusy(true);
    try {
      const result = await commitDrafts();
      if (result.invalid > 0) {
        toast(
          `${result.committed} valid mark(s) saved. ${result.invalid} invalid entr${result.invalid === 1 ? 'y was' : 'ies were'} kept for correction.`,
          'warning',
        );
      } else if (result.committed > 0) {
        toast(
          `${result.committed} mark(s) saved on this device and queued for syncing.`,
          'success',
        );
      } else {
        toast('No unfinished changes to save.', 'success');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Marks Entry"
        subtitle={
          isPhone
            ? `${context.cls.name} · ${subject.name}. Tap a student to enter every score in one place.`
            : `${context.cls.name} · ${subject.name}. Enter or Tab moves forward, arrows move around, paste from Excel fills multiple cells.`
        }
        actions={
          <>
            <button className="btn" onClick={exportSubject} type="button">
              <Download size={15} /> Export subject
            </button>
            <button
              className="btn"
              data-tour="marks-undo"
              onClick={() => store.undo()}
              disabled={!state.canUndo}
              type="button"
            >
              <Undo2 size={15} /> Undo
            </button>
          </>
        }
      />
      {context.cls ? (
        <SharedClassPanel classId={context.cls.id} subjectId={subject?.id ?? null} />
      ) : null}
      {locked ? (
        <div className="card flat row-between" style={{ marginBottom: 12 }}>
          <span className="row small">
            <AlertTriangle size={15} /> {lockReason} Marks are locked until the results are
            reopened.
          </span>
          <Link className="btn btn-sm" to="/results">
            Open Results
          </Link>
        </div>
      ) : null}
      {!locked && subjectBlockedReason ? (
        <div className="card flat row-between" style={{ marginBottom: 12 }} role="status">
          <span className="row small">
            <AlertTriangle size={15} /> {subjectBlockedReason}
          </span>
          {access.role === 'subject_teacher' ? (
            <button
              className="btn btn-sm"
              type="button"
              onClick={() => {
                const index = context.learners.findIndex(
                  (learner) => draftCountForLearner(learner.id) > 0,
                );
                if (index >= 0) setEntryIndex(index);
              }}
            >
              View student entries
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="row-between" style={{ marginBottom: 10 }}>
        <div className="segmented" role="tablist" aria-label="Subject scope">
          <button
            className={subjectScope === 'mine' ? 'active' : ''}
            onClick={() => setSubjectScope('mine')}
            role="tab"
            aria-selected={subjectScope === 'mine'}
            type="button"
          >
            My subjects ({mySubjects.length})
          </button>
          <button
            className={subjectScope === 'all' ? 'active' : ''}
            onClick={() => setSubjectScope('all')}
            role="tab"
            aria-selected={subjectScope === 'all'}
            type="button"
          >
            All subjects ({allSubjects.length})
          </button>
        </div>
        {mySubjects.length < allSubjects.length ? (
          <span className="hint">Subjects you do not teach are hidden unless you choose All.</span>
        ) : null}
      </div>
      <div className="tabs" role="tablist" aria-label="Subjects" style={{ marginBottom: 14 }}>
        {subjects.map((item) => {
          const itemCompletion = subjectCompletion(workspace, item.id);
          return (
            <button
              key={item.id}
              className={`tab ${item.id === subject.id ? 'active' : ''}`}
              onClick={() => setSelectedSubjectId(item.id)}
              role="tab"
              aria-selected={item.id === subject.id}
              type="button"
            >
              {item.name}
              {itemCompletion.outstanding > 0 ? (
                <span className="faint"> · {itemCompletion.outstanding} left</span>
              ) : (
                <Check size={12} style={{ marginLeft: 4, color: 'var(--success)' }} />
              )}
            </button>
          );
        })}
      </div>
      <div className="marks-toolbar" data-tour="marks-toolbar">
        <div style={{ position: 'relative', flex: 1, maxWidth: 320 }}>
          <Search
            size={15}
            style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-faint)' }}
          />
          <input
            className="input"
            style={{ paddingLeft: 32 }}
            placeholder="Find a learner"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Find a learner"
          />
        </div>
        {completion ? (
          <Badge tone={completion.outstanding === 0 ? 'success' : 'warning'}>
            {completion.entered}/{completion.required} marks · {completion.outstanding} outstanding
          </Badge>
        ) : null}
        {draftCount > 0 ? (
          <Badge tone="warning" data-testid="draft-count">
            {draftCount} uncommitted cell(s) · unfinished entries on this device
          </Badge>
        ) : null}
        {draftCount > 0 ? (
          <>
            <button
              className="btn btn-sm"
              type="button"
              data-testid="resume-drafts"
              onClick={resumeUnfinished}
            >
              <ListChecks size={14} /> Resume unfinished entries
            </button>
            <button
              className="btn btn-sm"
              type="button"
              data-testid="save-all-marks"
              disabled={busy || !editable}
              onClick={() => void saveAll()}
            >
              <Save size={14} /> Save All
            </button>
            <button
              className="btn btn-sm btn-ghost"
              type="button"
              data-testid="discard-drafts"
              onClick={() => void discardSubjectDrafts()}
            >
              <Trash2 size={14} /> Discard drafts
            </button>
          </>
        ) : null}
        {!isPhone && context.learners.length > 0 ? (
          <button
            className="btn btn-sm"
            type="button"
            data-testid="open-student-view"
            onClick={() => setEntryIndex(0)}
          >
            <Pencil size={14} /> Student by student
          </button>
        ) : null}
        <Badge
          data-tour="marks-status"
          tone={
            state.status === 'error' || state.status === 'conflict'
              ? 'danger'
              : state.status === 'saved'
                ? 'success'
                : 'default'
          }
        >
          {statusLabel}
        </Badge>
      </div>
      {isPhone ? (
        <div className="student-list" data-testid="student-list">
          {learners.length === 0 ? (
            <p className="hint">No learner matches that search.</p>
          ) : (
            learners.map((learner) => {
              const result = resultByLearner.get(learner.id);
              const pendingCount = draftCountForLearner(learner.id);
              return (
                <button
                  key={learner.id}
                  type="button"
                  className="student-row"
                  onClick={() => openEntryFor(learner.id)}
                  aria-label={`Open marks for ${learner.fullName}, student ${context.learners.findIndex((l) => l.id === learner.id) + 1} of ${context.learners.length}`}
                >
                  <span className="student-row-main">
                    <strong>{learner.fullName}</strong>
                    <span className="small muted">
                      {result?.complete
                        ? `Total ${formatNumber(result.total)} · ${positionLabel(result.finalPosition, true)}`
                        : `${result?.missingComponentIds.length ?? components.length} score(s) missing`}
                    </span>
                  </span>
                  <span className="student-row-meta">
                    {pendingCount > 0 ? (
                      <Badge tone="warning">{pendingCount} draft</Badge>
                    ) : result?.complete ? (
                      <Badge tone="success">Complete</Badge>
                    ) : null}
                    <Pencil size={15} />
                  </span>
                </button>
              );
            })
          )}
        </div>
      ) : (
        <div className="marks-scroll">
          <table className="marks-grid" data-tour="marks-grid">
            <thead>
              <tr>
                <th className="name-col">Student</th>
                {components.map((component) => (
                  <th key={component.id}>
                    {component.name}
                    <div style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>
                      /{component.max}
                    </div>
                  </th>
                ))}
                <th>CA total</th>
                <th>Exam scaled</th>
                <th>Total</th>
                <th>Position</th>
              </tr>
            </thead>
            <tbody>
              {learners.map((learner, rowIndex) => {
                const result = resultByLearner.get(learner.id);
                return (
                  <tr key={learner.id}>
                    <td className="name-col">
                      <button
                        type="button"
                        className="student-name-button"
                        onClick={() => openEntryFor(learner.id)}
                        aria-label={`Open student entry for ${learner.fullName}`}
                        title="Open student-by-student entry"
                      >
                        <span
                          style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}
                        >
                          {learner.fullName}
                        </span>
                      </button>
                      {!result?.complete ? (
                        <span className="row-flag">
                          <AlertTriangle size={10} />
                          {result?.missingComponentIds.length ?? components.length} missing
                        </span>
                      ) : null}
                    </td>
                    {components.map((component, columnIndex) => {
                      const key = keyFor(learner.id, component.id);
                      const legacy = legacyKeyFor(learner.id, component.id);
                      const draft = draftFor(learner.id, component.id);
                      const value = currentValue(learner.id, component.id);
                      const stored = workspace.marks[markKey(subject.id, learner.id, component.id)];
                      const classes = [
                        'cell-input',
                        draft?.error ? 'invalid' : '',
                        stored?.value === null || stored === undefined
                          ? 'missing'
                          : stored.value === 0
                            ? 'zero'
                            : 'filled',
                      ].join(' ');
                      return (
                        <td key={component.id}>
                          <input
                            ref={(element) => {
                              if (element)
                                inputs.current.set(`${learner.id}:${component.id}`, element);
                              else inputs.current.delete(`${learner.id}:${component.id}`);
                            }}
                            className={classes}
                            inputMode="decimal"
                            aria-label={`${learner.fullName} ${component.name} out of ${component.max}`}
                            title={draft?.error ?? `Maximum ${component.max}`}
                            value={value}
                            disabled={locked || !editable}
                            onChange={(event) => {
                              const nextValue = event.target.value;
                              touchDrafts(key, legacy);
                              const parsed = parseMarkInput(nextValue, component.max);
                              const error =
                                nextValue.trim() !== '' && !parsed.ok ? parsed.message : undefined;
                              const nextDraft: Draft = {
                                value: nextValue,
                                error,
                                ...cellIdentity(workspace, subject, learner.id, component.id),
                                updatedAt: new Date().toISOString(),
                              };
                              setDrafts((current) => {
                                const next = { ...current, [key]: nextDraft };
                                if (legacy !== key) delete next[legacy];
                                return next;
                              });
                              void persistDraft(key, nextDraft);
                              if (legacy !== key) void deleteDraft(legacy);
                            }}
                            onBlur={() => commitCell(learner.id, component.id)}
                            onKeyDown={(event) => onKeyDown(event, rowIndex, columnIndex)}
                            onPaste={(event) => onPaste(event, rowIndex, columnIndex)}
                          />
                        </td>
                      );
                    })}
                    <td className="computed">{formatNumber(result?.caTotal)}</td>
                    <td className="computed">{formatNumber(result?.examScaled)}</td>
                    <td className="computed strong">{formatNumber(result?.total)}</td>
                    <td className="computed">
                      {result?.complete ? (
                        positionLabel(result.finalPosition, true)
                      ) : (
                        <span className="faint">
                          {positionLabel(result?.provisionalPosition ?? null, false)}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint mt-2">
        Blank is not zero. A blank cell stays missing until you enter a value; 0 is a real mark.
        Positions marked provisional are not final. Every score you type is saved on this device
        straight away, even before you press Save.
      </p>
      {entryLearner ? (
        <StudentEntryModal
          learner={entryLearner}
          index={entryIndex ?? 0}
          total={context.learners.length}
          className={context.cls.name}
          subject={subject}
          scheme={scheme}
          components={components}
          workspace={workspace}
          draftValues={Object.fromEntries(
            components.map((component) => {
              const draft = draftFor(entryLearner.id, component.id);
              if (draft) return [component.id, draft.value];
              const stored = workspace.marks[markKey(subject.id, entryLearner.id, component.id)];
              return [
                component.id,
                stored?.value === null || stored?.value === undefined ? '' : String(stored.value),
              ];
            }),
          )}
          errors={Object.fromEntries(
            components.map((component) => [
              component.id,
              draftFor(entryLearner.id, component.id)?.error,
            ]),
          )}
          storedValues={Object.fromEntries(
            components.map((component) => [
              component.id,
              workspace.marks[markKey(subject.id, entryLearner.id, component.id)]?.value ?? null,
            ]),
          )}
          canEdit={editable}
          lockedReason={lockReason}
          busy={busy}
          dirtyCount={draftCountForLearner(entryLearner.id)}
          cloudStatus={cloudStatus}
          onDraftChange={(componentId, value) => setDraftValue(entryLearner.id, componentId, value)}
          onPrevious={() => setEntryIndex((index) => Math.max(0, (index ?? 0) - 1))}
          onNext={() =>
            setEntryIndex((index) => Math.min(context.learners.length - 1, (index ?? 0) + 1))
          }
          onSaveAndClose={() => {
            void (async () => {
              setBusy(true);
              try {
                const result = await commitDrafts({ learnerId: entryLearner.id });
                if (result.invalid > 0) {
                  toast(
                    'Some entries for this student are invalid. Fix the highlighted fields; other saved changes are kept.',
                    'warning',
                  );
                  return;
                }
                toast(
                  result.committed > 0
                    ? 'Student marks saved on this device.'
                    : 'No changes to save for this student.',
                  'success',
                );
                setEntryIndex(null);
              } finally {
                setBusy(false);
              }
            })();
          }}
          onSaveAndNext={() => {
            void (async () => {
              setBusy(true);
              try {
                const result = await commitDrafts({ learnerId: entryLearner.id });
                if (result.invalid > 0) {
                  toast(
                    'Fix the highlighted entries before moving on. Nothing valid was discarded.',
                    'warning',
                  );
                  return;
                }
                setEntryIndex((index) => Math.min(context.learners.length - 1, (index ?? 0) + 1));
              } finally {
                setBusy(false);
              }
            })();
          }}
          onSaveAll={() => void saveAll()}
          onClose={() => {
            if (draftCountForLearner(entryLearner.id) > 0) {
              toast(
                'Closed. Unfinished entries stay saved on this device — use Resume unfinished entries to continue.',
                'success',
              );
            }
            setEntryIndex(null);
          }}
        />
      ) : null}
    </>
  );
}
