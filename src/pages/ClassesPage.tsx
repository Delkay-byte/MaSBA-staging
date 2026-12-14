import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  Copy,
  FileSpreadsheet,
  GraduationCap,
  Plus,
  School,
  Users,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, EmptyState, Field, Modal } from '../components/ui';
import { useWorkspaceState, useWorkspaceStore } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastProvider';
import { createAcademicYear, createClass, createTerm, reuseClassStructure } from '../data/actions';
import { formatDate } from '../lib/format';

type ModalKind = 'year' | 'term' | 'class' | 'reuse' | null;

export function ClassesPage() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const [modal, setModal] = useState<ModalKind>(null);
  const [name, setName] = useState('');
  const [level, setLevel] = useState('');
  const [yearId, setYearId] = useState('');
  const [termId, setTermId] = useState('');
  const [reuseClassId, setReuseClassId] = useState('');

  const open = (kind: ModalKind) => {
    setName('');
    setLevel('');
    setYearId(workspace.academicYears[0]?.id ?? '');
    setTermId(workspace.terms[0]?.id ?? '');
    setModal(kind);
  };

  const submit = () => {
    if (!name.trim()) {
      toast('Enter a name first.', 'warning');
      return;
    }
    try {
      if (modal === 'year') {
        store.update((current) => createAcademicYear(current, name.trim()));
      } else if (modal === 'term') {
        if (!yearId) throw new Error('Choose an academic year.');
        store.update((current) => createTerm(current, yearId, name.trim()));
      } else if (modal === 'class') {
        if (!termId) throw new Error('Choose a term.');
        store.update((current) =>
          createClass(current, termId, name.trim(), level.trim() || name.trim()),
        );
      } else if (modal === 'reuse') {
        if (!reuseClassId) throw new Error('Choose a class to reuse.');
        store.update((current) =>
          reuseClassStructure(current, reuseClassId, { termName: name.trim() }),
        );
      }
      toast('Saved.', 'success');
      setModal(null);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not save.', 'error');
    }
  };

  const setActive = (classId: string) => {
    const cls = workspace.classes.find((c) => c.id === classId);
    const term = workspace.terms.find((t) => t.id === cls?.termId);
    store.update((current) => ({
      ...current,
      settings: {
        ...current.settings,
        activeClassId: classId,
        activeTermId: term?.id ?? null,
        activeAcademicYearId: term?.academicYearId ?? null,
      },
    }));
    toast('Active class changed.', 'success');
  };

  return (
    <>
      <PageHeader
        title="Classes"
        subtitle="Academic years, terms and classes. Previous terms stay intact when you start a new one."
        actions={
          <>
            <Link className="btn" to="/import">
              <FileSpreadsheet size={15} /> Import workbook
            </Link>
            <button className="btn btn-primary" onClick={() => open('year')} type="button">
              <Plus size={15} /> New academic year
            </button>
          </>
        }
      />

      {workspace.academicYears.length === 0 ? (
        <EmptyState
          icon={<School size={22} />}
          title="No academic year yet"
          description="Create an academic year, then a term and a class. Or import the existing Excel workbook and MaSBA will build them for you."
          action={
            <div className="row">
              <button className="btn btn-primary" onClick={() => open('year')} type="button">
                <Plus size={15} /> New academic year
              </button>
              <Link className="btn" to="/import">
                Import workbook
              </Link>
            </div>
          }
        />
      ) : (
        <div className="stack">
          {workspace.academicYears.map((year) => {
            const terms = workspace.terms.filter((t) => t.academicYearId === year.id);
            return (
              <Card key={year.id}>
                <CardHead
                  title={
                    <span className="row">
                      <CalendarDays size={16} /> {year.name}
                      {workspace.settings.activeAcademicYearId === year.id ? (
                        <Badge tone="blue">Active</Badge>
                      ) : null}
                    </span>
                  }
                  subtitle={`Created ${formatDate(year.createdAt)} · ${terms.length} term(s)`}
                  actions={
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        setYearId(year.id);
                        setName('');
                        setModal('term');
                      }}
                      type="button"
                    >
                      <Plus size={13} /> Add term
                    </button>
                  }
                />

                {terms.length === 0 ? (
                  <p className="muted small">No terms in this year yet.</p>
                ) : (
                  <div className="grid grid-2">
                    {terms.map((term) => {
                      const classes = workspace.classes.filter((c) => c.termId === term.id);
                      return (
                        <div key={term.id} className="card flat">
                          <div className="row-between">
                            <strong style={{ fontSize: 13.5 }}>{term.name}</strong>
                            <button
                              className="btn btn-sm btn-ghost"
                              onClick={() => {
                                setTermId(term.id);
                                setName('');
                                setLevel('');
                                setModal('class');
                              }}
                              type="button"
                            >
                              <Plus size={13} /> Class
                            </button>
                          </div>
                          <div className="stack-sm mt-2">
                            {classes.length === 0 ? (
                              <p className="muted small">No classes in this term.</p>
                            ) : (
                              classes.map((cls) => {
                                const learnerCount = workspace.learners.filter(
                                  (l) => l.classId === cls.id && l.status === 'active',
                                ).length;
                                const subjectCount = workspace.subjects.filter(
                                  (s) => s.classId === cls.id,
                                ).length;
                                return (
                                  <div
                                    key={cls.id}
                                    className={`action-item ${workspace.settings.activeClassId === cls.id ? 'active' : ''}`}
                                  >
                                    <span className="action-icon">
                                      <GraduationCap size={14} />
                                    </span>
                                    <span style={{ flex: 1 }}>
                                      <div className="action-title">
                                        {cls.name}{' '}
                                        {workspace.settings.activeClassId === cls.id ? (
                                          <Badge tone="success">Active</Badge>
                                        ) : null}
                                      </div>
                                      <div className="action-sub">
                                        <Users size={11} /> {learnerCount} learners · {subjectCount}{' '}
                                        subjects
                                      </div>
                                    </span>
                                    <span className="row" style={{ gap: 4 }}>
                                      {workspace.settings.activeClassId !== cls.id ? (
                                        <button
                                          className="btn btn-sm"
                                          onClick={() => setActive(cls.id)}
                                          type="button"
                                        >
                                          Use
                                        </button>
                                      ) : null}
                                      <button
                                        className="icon-btn"
                                        title="Reuse roster in a new term"
                                        aria-label={`Reuse roster from ${cls.name}`}
                                        onClick={() => {
                                          setReuseClassId(cls.id);
                                          setName('');
                                          setModal('reuse');
                                        }}
                                        type="button"
                                      >
                                        <Copy size={14} />
                                      </button>
                                    </span>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={modal !== null}
        title={
          modal === 'year'
            ? 'New academic year'
            : modal === 'term'
              ? 'New term'
              : modal === 'class'
                ? 'New class'
                : 'Reuse roster in a new term'
        }
        onClose={() => setModal(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setModal(null)} type="button">
              Cancel
            </button>
            <button className="btn btn-primary" onClick={submit} type="button">
              Save
            </button>
          </>
        }
      >
        {modal === 'term' ? (
          <Field label="Academic year">
            <select className="select" value={yearId} onChange={(e) => setYearId(e.target.value)}>
              {workspace.academicYears.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        {modal === 'class' ? (
          <>
            <Field label="Term">
              <select className="select" value={termId} onChange={(e) => setTermId(e.target.value)}>
                {workspace.terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Level or stream" hint="For example Basic One">
              <input className="input" value={level} onChange={(e) => setLevel(e.target.value)} />
            </Field>
          </>
        ) : null}
        {modal === 'reuse' ? (
          <>
            <Field label="Copy roster and subjects from">
              <select
                className="select"
                value={reuseClassId}
                onChange={(e) => setReuseClassId(e.target.value)}
              >
                {workspace.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <p className="hint">
              Learners and subjects are copied. Marks are not. The previous term stays unchanged.
            </p>
          </>
        ) : null}
        <Field
          label={
            modal === 'year'
              ? 'Year name'
              : modal === 'term'
                ? 'Term name'
                : modal === 'class'
                  ? 'Class name'
                  : 'New term name'
          }
          hint={
            modal === 'year'
              ? 'For example 2026/2027'
              : modal === 'term'
                ? 'For example First Term'
                : undefined
          }
        >
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
            }}
            autoFocus
          />
        </Field>
      </Modal>
    </>
  );
}
