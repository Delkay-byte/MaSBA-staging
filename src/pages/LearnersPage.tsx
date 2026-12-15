import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Pencil, Plus, Search, Users } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, EmptyState, Field, Modal } from '../components/ui';
import { useActiveContext } from '../app/selectors';
import { addLearner, updateLearner } from '../data/actions';
import { computeOverallResults, computeSubjectResults } from '../domain/assessment';
import type { Learner } from '../domain/types';
import { formatNumber, initials, positionLabel } from '../lib/format';
import { downloadTextFile, safeFilename, toCsv } from '../domain/csv';
import { useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import { useToast } from '../app/hooks';
type SortMode = 'name-az' | 'name-za' | 'position' | 'roster';
type GenderFilter = 'all' | 'boy' | 'girl' | 'needs-correction';
export function LearnersPage() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const context = useActiveContext();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | Learner['status']>('active');
  const [sort, setSort] = useState<SortMode>('name-az');
  const [genderFilter, setGenderFilter] = useState<GenderFilter>('all');
  const [newGender, setNewGender] = useState<'boy' | 'girl'>('boy');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Learner | null>(null);
  const [viewing, setViewing] = useState<Learner | null>(null);
  const [name, setName] = useState('');
  const [editName, setEditName] = useState('');
  const [editStatus, setEditStatus] = useState<Learner['status']>('active');
  const [editGender, setEditGender] = useState<'boy' | 'girl' | 'unspecified'>('unspecified');
  const overall = useMemo(
    () => (context.cls ? computeOverallResults(workspace, context.cls.id) : null),
    [workspace, context.cls],
  );
  const positionById = useMemo(() => {
    const map = new Map<
      string,
      {
        provisional: number | null;
        final: number | null;
        average: number | null;
        complete: boolean;
      }
    >();
    for (const result of overall?.results ?? []) {
      map.set(result.learnerId, {
        provisional: result.provisionalPosition,
        final: result.finalPosition,
        average: result.average,
        complete: result.complete,
      });
    }
    return map;
  }, [overall]);
  if (!context.cls) {
    return (
      <>
        <PageHeader title="Learners" subtitle="The master learner list for the active class." />
        <EmptyState
          icon={<Users size={22} />}
          title="No class selected"
          description="Create or select a class before adding learners."
          action={
            <Link className="btn btn-primary" to="/classes">
              Set up a class
            </Link>
          }
        />
      </>
    );
  }
  const allLearners = workspace.learners.filter((l) => l.classId === context.cls!.id);
  const rosterIndex = new Map(allLearners.map((learner, index) => [learner.id, index]));
  const filtered = allLearners
    .filter((learner) => (status === 'all' ? true : learner.status === status))
    .filter((learner) => {
      if (genderFilter === 'all') return true;
      if (genderFilter === 'needs-correction') {
        return !learner.gender || learner.gender === 'unspecified';
      }
      return learner.gender === genderFilter;
    })
    .filter((learner) => learner.fullName.toLowerCase().includes(query.toLowerCase().trim()))
    .sort((a, b) => {
      if (sort === 'name-az') return a.fullName.localeCompare(b.fullName);
      if (sort === 'name-za') return b.fullName.localeCompare(a.fullName);
      if (sort === 'roster') return (rosterIndex.get(a.id) ?? 0) - (rosterIndex.get(b.id) ?? 0);
      const pa = positionById.get(a.id)?.provisional ?? Number.MAX_SAFE_INTEGER;
      const pb = positionById.get(b.id)?.provisional ?? Number.MAX_SAFE_INTEGER;
      return pa - pb || a.fullName.localeCompare(b.fullName);
    });
  const add = () => {
    if (!name.trim()) {
      toast('Enter the learner name.', 'warning');
      return;
    }
    store.update((current) => addLearner(current, context.cls!.id, name.trim(), newGender));
    toast('Learner added.', 'success');
    setName('');
    setNewGender('boy');
    setAdding(false);
  };
  const saveEdit = () => {
    if (!editing) return;
    if (!editName.trim()) {
      toast('A learner needs a name.', 'warning');
      return;
    }
    store.update((current) =>
      updateLearner(current, editing.id, {
        fullName: editName,
        status: editStatus,
        gender: editGender,
      }),
    );
    toast('Learner updated.', 'success');
    setEditing(null);
  };
  const exportRoster = () => {
    const csv = toCsv(
      ['Learner ID', 'Full name', 'Gender', 'Status', 'Overall average', 'Provisional position'],
      allLearners.map((learner) => {
        const position = positionById.get(learner.id);
        return [
          learner.id,
          learner.fullName,
          learner.gender === 'boy' || learner.gender === 'girl'
            ? learner.gender
            : 'needs-correction',
          learner.status,
          position?.average ?? '',
          position?.provisional ?? '',
        ];
      }),
    );
    downloadTextFile(`${safeFilename(`MaSBA roster ${context.cls!.name}`)}.csv`, csv);
  };
  return (
    <>
      <PageHeader
        title="Learners"
        subtitle={`${allLearners.length} learner record(s) in ${context.cls.name}. Names are not identity: each learner keeps a permanent ID.`}
        actions={
          <>
            <button className="btn" onClick={exportRoster} type="button">
              <Download size={15} /> Export roster
            </button>
            <button
              className="btn btn-primary"
              data-tour="learners-actions"
              onClick={() => setAdding(true)}
              type="button"
            >
              <Plus size={15} /> Add learner
            </button>
          </>
        }
      />
      <Card data-tour="learners-register">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div className="row" style={{ flex: 1 }}>
            <div style={{ position: 'relative', flex: 1, maxWidth: 340 }}>
              <Search
                size={15}
                style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-faint)' }}
              />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                placeholder="Search learners"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Search learners"
              />
            </div>
            <select
              className="select"
              style={{ width: 140 }}
              value={status}
              onChange={(event) => setStatus(event.target.value as typeof status)}
              aria-label="Filter by status"
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="transferred">Transferred</option>
              <option value="all">All statuses</option>
            </select>
            <select
              className="select"
              style={{ width: 150 }}
              value={genderFilter}
              onChange={(event) => setGenderFilter(event.target.value as GenderFilter)}
              aria-label="Filter by gender"
            >
              <option value="all">All learners</option>
              <option value="boy">Boys</option>
              <option value="girl">Girls</option>
              <option value="needs-correction">Need gender</option>
            </select>
            <select
              className="select"
              style={{ width: 150 }}
              value={sort}
              onChange={(event) => setSort(event.target.value as SortMode)}
              aria-label="Sort learners"
            >
              <option value="name-az">Name A–Z</option>
              <option value="name-za">Name Z–A</option>
              <option value="position">Overall position</option>
              <option value="roster">Original roster order</option>
            </select>
          </div>
          <span className="muted small">{filtered.length} shown</span>
        </div>
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Users size={22} />}
            title="No learners match"
            description="No learner matches the current search, status or gender filter. Change the filter, or add a learner."
          />
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Learner</th>
                  <th>Status</th>
                  <th>Gender</th>
                  <th className="num">Average</th>
                  <th className="num">Overall position</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((learner) => {
                  const position = positionById.get(learner.id);
                  return (
                    <tr key={learner.id}>
                      <td>
                        <div className="row">
                          <span
                            className="kpi-icon"
                            style={{ width: 30, height: 30, borderRadius: 9, fontSize: 11 }}
                            aria-hidden="true"
                          >
                            {initials(learner.fullName)}
                          </span>
                          <span>
                            <div className="name">{learner.fullName}</div>
                            <div className="faint small mono">{learner.id}</div>
                          </span>
                        </div>
                      </td>
                      <td>
                        <Badge
                          tone={
                            learner.status === 'active'
                              ? 'success'
                              : learner.status === 'transferred'
                                ? 'warning'
                                : 'default'
                          }
                        >
                          {learner.status}
                        </Badge>
                      </td>
                      <td>
                        {learner.gender === 'boy' || learner.gender === 'girl' ? (
                          <Badge tone="default">{learner.gender === 'boy' ? 'Boy' : 'Girl'}</Badge>
                        ) : (
                          <Badge tone="warning">Needs correction</Badge>
                        )}
                      </td>
                      <td className="num">{formatNumber(position?.average)}</td>
                      <td className="num">
                        {position ? (
                          <span
                            title={
                              position.complete
                                ? 'Final position'
                                : 'Provisional until all subjects are complete'
                            }
                          >
                            {positionLabel(
                              position.final ?? position.provisional,
                              position.final !== null,
                            )}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            className="icon-btn"
                            onClick={() => setViewing(learner)}
                            aria-label={`View details for ${learner.fullName}`}
                            title="View details"
                            type="button"
                          >
                            <Search size={14} />
                          </button>
                          <button
                            className="icon-btn"
                            onClick={() => {
                              setEditing(learner);
                              setEditName(learner.fullName);
                              setEditStatus(learner.status);
                              setEditGender(learner.gender ?? 'unspecified');
                            }}
                            aria-label={`Edit ${learner.fullName}`}
                            title="Edit learner"
                            type="button"
                          >
                            <Pencil size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Modal
        open={adding}
        title="Add learner"
        description={`Add a learner to ${context.cls.name}.`}
        onClose={() => setAdding(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setAdding(false)} type="button">
              Cancel
            </button>
            <button className="btn btn-primary" onClick={add} type="button">
              Add
            </button>
          </>
        }
      >
        <Field label="Full name">
          <input
            className="input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') add();
            }}
            autoFocus
          />
        </Field>
        <Field label="Gender" hint="Required. Used only for descriptive group analysis.">
          <div className="row" role="radiogroup" aria-label="Gender">
            <label className="row" style={{ gap: 6 }}>
              <input
                type="radio"
                name="new-learner-gender"
                checked={newGender === 'boy'}
                onChange={() => setNewGender('boy')}
              />
              Boy
            </label>
            <label className="row" style={{ gap: 6 }}>
              <input
                type="radio"
                name="new-learner-gender"
                checked={newGender === 'girl'}
                onChange={() => setNewGender('girl')}
              />
              Girl
            </label>
          </div>
        </Field>
      </Modal>
      <Modal
        open={editing !== null}
        title="Edit learner"
        onClose={() => setEditing(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setEditing(null)} type="button">
              Cancel
            </button>
            <button className="btn btn-primary" onClick={saveEdit} type="button">
              Save
            </button>
          </>
        }
      >
        <Field label="Full name">
          <input
            className="input"
            value={editName}
            onChange={(event) => setEditName(event.target.value)}
          />
        </Field>
        <Field
          label="Status"
          hint="Inactive and transferred learners stay in history but are not ranked."
        >
          <select
            className="select"
            value={editStatus}
            onChange={(event) => setEditStatus(event.target.value as Learner['status'])}
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="transferred">Transferred</option>
          </select>
        </Field>
        <Field
          label="Gender"
          hint="Set Boy or Girl when it is missing. There is no third gender category. Never inferred from a name."
        >
          <select
            className="select"
            value={editGender}
            onChange={(event) =>
              setEditGender(event.target.value as 'boy' | 'girl' | 'unspecified')
            }
          >
            <option value="unspecified">Not recorded — needs correction</option>
            <option value="boy">Boy</option>
            <option value="girl">Girl</option>
          </select>
        </Field>
      </Modal>
      <Modal
        open={viewing !== null}
        title={viewing ? viewing.fullName : 'Learner'}
        description={viewing ? `${context.cls.name} · ${viewing.id}` : undefined}
        onClose={() => setViewing(null)}
        wide
      >
        {viewing ? <LearnerDetails learner={viewing} /> : null}
      </Modal>
    </>
  );
}
function LearnerDetails({ learner }: { learner: Learner }) {
  const { workspace } = useWorkspaceState();
  const subjects = workspace.subjects.filter((s) => s.classId === learner.classId);
  const overall = computeOverallResults(workspace, learner.classId);
  const learnerOverall = overall.results.find((r) => r.learnerId === learner.id);
  return (
    <div className="stack">
      <div className="row-between">
        <Badge>{learner.status}</Badge>
        <span className="small muted">
          Overall average {formatNumber(learnerOverall?.average)} ·{' '}
          {positionLabel(
            learnerOverall?.finalPosition ?? learnerOverall?.provisionalPosition ?? null,
            learnerOverall?.finalPosition !== null && learnerOverall?.finalPosition !== undefined,
          )}
        </span>
      </div>
      <div className="table-wrap" tabIndex={0}>
        <table className="table">
          <thead>
            <tr>
              <th>Subject</th>
              <th className="num">CA</th>
              <th className="num">Exam</th>
              <th className="num">Total</th>
              <th className="num">Position</th>
            </tr>
          </thead>
          <tbody>
            {subjects.map((subject) => {
              const result = computeSubjectResults(workspace, subject.id).find(
                (r) => r.learnerId === learner.id,
              );
              return (
                <tr key={subject.id}>
                  <td className="name">{subject.name}</td>
                  <td className="num">{formatNumber(result?.caTotal)}</td>
                  <td className="num">{formatNumber(result?.examScaled)}</td>
                  <td className="num">{formatNumber(result?.total)}</td>
                  <td className="num">
                    {result?.complete ? (
                      positionLabel(result.finalPosition, true)
                    ) : (
                      <span className="muted">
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
      {learnerOverall && !learnerOverall.complete ? (
        <p className="hint">
          {learnerOverall.missingSubjectIds.length} subject result(s) incomplete. Overall position
          is provisional.
        </p>
      ) : null}
    </div>
  );
}
