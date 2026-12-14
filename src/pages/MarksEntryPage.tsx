import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, Download, Search, Table2, Undo2 } from 'lucide-react';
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
import { deleteDraft, readDrafts, saveDraft } from '../offline/drafts';
import { SharedClassPanel } from '../components/SharedClassPanel';
import { useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import { useToast } from '../app/hooks';
interface Draft {
  value: string;
  error?: string;
}
function parseMarkInput(
  value: string,
  max: number,
): { ok: true; value: number | null } | { ok: false; message: string } {
  const text = value.trim();
  if (text === '') return { ok: true, value: null };
  const numeric = Number(text.replace(',', '.'));
  if (!Number.isFinite(numeric)) return { ok: false, message: 'Enter a number.' };
  if (numeric < 0) return { ok: false, message: 'A mark cannot be negative.' };
  if (numeric > max) return { ok: false, message: `Maximum is ${max}.` };
  if (Math.round(numeric * 100) !== numeric * 100) {
    return { ok: false, message: 'Use at most 2 decimal places.' };
  }
  return { ok: true, value: numeric };
}
export function MarksEntryPage() {
  const state = useWorkspaceState();
  const { workspace } = state;
  const store = useWorkspaceStore();
  const toast = useToast();
  const context = useActiveContext();
  const allSubjects = context.subjects;
  const mySubjects = useMemo(() => allSubjects.filter(isAssignedToMe), [allSubjects]);
  const [subjectScope, setSubjectScope] = useState<'mine' | 'all'>('mine');
  const subjects = subjectScope === 'mine' && mySubjects.length > 0 ? mySubjects : allSubjects;
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(
    subjects[0]?.id ?? null,
  );
  const [query, setQuery] = useState('');
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const inputs = useRef(new Map<string, HTMLInputElement>());
  useEffect(() => {
    let active = true;
    void readDrafts()
      .then((restored) => {
        if (active) setDrafts(restored);
      })
      .catch(() => {
        if (active) setDrafts({});
      });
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
      setSelectedSubjectId(subjects[0].id);
    }
  }, [subjects, selectedSubjectId]);
  const draftCount = Object.keys(drafts).length;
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
    return (
      <>
        <PageHeader title="Marks Entry" subtitle={context.cls.name} />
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
      </>
    );
  }
  const focusCell = (rowIndex: number, columnIndex: number) => {
    const learner = learners[rowIndex];
    const component = components[columnIndex];
    if (!learner || !component) return;
    inputs.current.get(`${learner.id}:${component.id}`)?.focus();
    inputs.current.get(`${learner.id}:${component.id}`)?.select();
  };
  const getDraftKey = (learnerId: string, componentId: string) => `${learnerId}:${componentId}`;
  const currentValue = (learnerId: string, componentId: string): string => {
    const draft = drafts[getDraftKey(learnerId, componentId)];
    if (draft) return draft.value;
    const entry = workspace.marks[markKey(subject.id, learnerId, componentId)];
    return entry?.value === null || entry?.value === undefined ? '' : String(entry.value);
  };
  const commitCell = (learnerId: string, componentId: string): boolean => {
    const key = getDraftKey(learnerId, componentId);
    const draft = drafts[key];
    if (!draft) return true;
    const component = components.find((c) => c.id === componentId);
    if (!component) return true;
    const parsed = parseMarkInput(draft.value, component.max);
    if (!parsed.ok) {
      setDrafts((current) => ({ ...current, [key]: { ...draft, error: parsed.message } }));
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
      return next;
    });
    void deleteDraft(key);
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
    const key = getDraftKey(learner.id, component.id);
    if (event.key === 'Escape') {
      event.preventDefault();
      setDrafts((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      void deleteDraft(key);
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
          invalidDrafts[getDraftKey(learner.id, component.id)] = {
            value: cell,
            error: parsed.message,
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
  return (
    <>
      <PageHeader
        title="Marks Entry"
        subtitle={`${context.cls.name} · ${subject.name}. Enter or Tab moves forward, arrows move around, paste from Excel fills multiple cells.`}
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
        {draftCount > 0 ? <Badge tone="warning">{draftCount} uncommitted cell(s)</Badge> : null}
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
                    <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {learner.fullName}
                    </div>
                    {!result?.complete ? (
                      <span className="row-flag">
                        <AlertTriangle size={10} />
                        {result?.missingComponentIds.length ?? components.length} missing
                      </span>
                    ) : null}
                  </td>
                  {components.map((component, columnIndex) => {
                    const key = getDraftKey(learner.id, component.id);
                    const draft = drafts[key];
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
                          disabled={locked}
                          onChange={(event) => {
                            const value = event.target.value;
                            setDrafts((current) => ({ ...current, [key]: { value } }));
                            void saveDraft(key, { value });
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
      <p className="hint mt-2">
        Blank is not zero. A blank cell stays missing until you enter a value; 0 is a real mark.
        Positions marked provisional are not final.
      </p>
    </>
  );
}
