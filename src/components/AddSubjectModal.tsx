import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, Users } from 'lucide-react';
import { Field, Modal } from './ui';
import { addSubject } from '../data/actions';
import {
  useSharedClasses,
  useSync,
  useToast,
  useWorkspaceState,
  useWorkspaceStore,
} from '../app/hooks';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';
import type { ClassMember } from '../cloud/collabGateway';
import type { Subject } from '../domain/types';
import { owopCreationError, isNurseryOrKg } from '../domain/owop';

export interface AddSubjectModalProps {
  open: boolean;
  classId: string | null;
  className?: string;
  onClose: () => void;
  onCreated?: (subject: Subject) => void;
}

/**
 * Manual subject creation. The Class Teacher's own subjects need no extra
 * invitation or assignment. Another teacher can be selected only from
 * verified active Subject Teacher memberships returned by the backend.
 */
export function AddSubjectModal({
  open,
  classId,
  className,
  onClose,
  onCreated,
}: AddSubjectModalProps) {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const { collab, engine, collabState } = useSync();
  const sharedClasses = useSharedClasses();
  const googleAuthStatus = useGoogleAuthStatus();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [schemeId, setSchemeId] = useState('');
  const [includeInOverall, setIncludeInOverall] = useState(true);
  const [assignment, setAssignment] = useState('');
  const [members, setMembers] = useState<ClassMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const cls = workspace.classes.find((item) => item.id === classId) ?? null;
  const sharedClass = classId
    ? (sharedClasses.classes.find((row) => row.clientId === classId) ?? null)
    : null;
  const defaultScheme =
    workspace.schemes.find((scheme) => scheme.id === workspace.settings.defaultSchemeId) ??
    workspace.schemes[0] ??
    null;
  const chosenScheme = schemeId
    ? (workspace.schemes.find((scheme) => scheme.id === schemeId) ?? null)
    : defaultScheme;
  const verifiedTeachers = members.filter(
    (member) => member.status === 'active' && member.role === 'subject_teacher',
  );
  const canAssignVerified =
    sharedClass?.role === 'class_teacher' &&
    googleAuthStatus === 'signed-in' &&
    collabState.status !== 'local-only';

  useEffect(() => {
    if (!open) return;
    setName('');
    setCode('');
    setSchemeId('');
    setIncludeInOverall(true);
    setAssignment('');
    setError('');
    setBusy(false);
    setMembers([]);
    if (googleAuthStatus === 'signed-in' && collabState.status !== 'local-only') {
      void sharedClasses.refresh({ force: true });
    }
    // Reset only when the dialog opens for a class.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, classId]);

  useEffect(() => {
    if (!open || !sharedClass || !canAssignVerified) return;
    let cancelled = false;
    setMembersLoading(true);
    void collab
      .members(sharedClass.classId)
      .then((rows) => {
        if (!cancelled) setMembers(rows);
      })
      .catch(() => {
        if (!cancelled) setMembers([]);
      })
      .finally(() => {
        if (!cancelled) setMembersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, sharedClass, canAssignVerified, collab]);

  const previewCode = useMemo(() => {
    const trimmed = code.trim().toUpperCase();
    if (trimmed) return trimmed;
    return (
      name
        .trim()
        .replace(/[^A-Za-z0-9]/g, '')
        .slice(0, 3)
        .toUpperCase() || 'Auto'
    );
  }, [code, name]);

  const save = async () => {
    if (!classId || !cls) {
      setError('Choose a class before adding subjects.');
      return;
    }
    const trimmed = name.trim().replace(/\s+/g, ' ');
    if (!trimmed) {
      setError('Enter a subject name.');
      return;
    }
    const owopIssue = owopCreationError(cls.level, trimmed);
    if (owopIssue) {
      setError(owopIssue);
      return;
    }
    setError('');
    setBusy(true);
    let createdSubject: Subject | null = null;
    try {
      store.update((current) => {
        const beforeIds = new Set(current.subjects.map((subject) => subject.id));
        const next = addSubject(current, classId, trimmed, schemeId || undefined, {
          code: code.trim() || undefined,
          includeInOverall,
          assignedToMe: !assignment,
        });
        createdSubject = next.subjects.find((subject) => !beforeIds.has(subject.id)) ?? null;
        return next;
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not add the subject.');
      setBusy(false);
      return;
    }
    if (assignment && createdSubject) {
      if (!canAssignVerified || !sharedClass) {
        toast(
          'Subject added. Reconnect and accept teacher invitations before assigning it to another teacher.',
          'warning',
        );
      } else {
        let assigned = false;
        for (let attempt = 0; attempt < 12 && !assigned; attempt += 1) {
          if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 300));
          try {
            await engine.syncNow();
            const progress = await collab.progress(sharedClass.classId);
            const cloudSubject = progress?.subjects.find(
              (row) => row.clientId === createdSubject!.id,
            );
            if (cloudSubject) {
              await collab.assignTeacher(cloudSubject.subjectId, assignment, true, false);
              assigned = true;
              toast('Subject added and assigned to the verified teacher.', 'success');
            }
          } catch {
            // Retry while the new class snapshot/teacher list settles.
          }
        }
        if (!assigned) {
          toast(
            'Subject added, but the teacher assignment could not be confirmed. Assign it from My class after the class syncs.',
            'warning',
          );
        }
      }
    } else {
      toast('Subject added with blank marks for every existing learner.', 'success');
    }
    setBusy(false);
    if (createdSubject) onCreated?.(createdSubject);
    onClose();
  };

  return (
    <Modal
      open={open}
      title="Add subject"
      description={
        className
          ? `Add a subject to ${className}. No workbook upload is needed.`
          : 'Add a subject to the active class. No workbook upload is needed.'
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} type="button">
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void save()}
            disabled={busy}
            type="button"
          >
            <BookOpen size={14} /> {busy ? 'Saving…' : 'Add subject'}
          </button>
        </>
      }
    >
      <Field label="Subject name">
        <input
          className="input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="For example Mathematics"
          autoFocus
        />
      </Field>
      <div className="grid grid-2">
        <Field label="Subject code" hint={`Optional. Leave blank to use ${previewCode}.`}>
          <input
            className="input"
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            placeholder={previewCode}
            maxLength={12}
          />
        </Field>
        <div className="field">
          <span className="label">Assessment scheme</span>
          <div className="card flat" style={{ padding: 10 }}>
            <strong className="small">{chosenScheme?.name ?? 'No scheme configured'}</strong>
            {chosenScheme ? (
              <p className="hint" style={{ marginBottom: 0 }}>
                {chosenScheme.components
                  .slice()
                  .sort((a, b) => a.order - b.order)
                  .map((component) => `${component.name} /${component.max}`)
                  .join(' · ')}
              </p>
            ) : (
              <p className="error-text">Create an assessment scheme in Settings first.</p>
            )}
          </div>
        </div>
      </div>
      <Field
        label="Use an existing scheme"
        hint="Leave the default selected to copy the configured default scheme."
      >
        <select
          className="select"
          value={schemeId}
          onChange={(event) => setSchemeId(event.target.value)}
          aria-label="Assessment scheme for new subject"
        >
          <option value="">
            Copy the default scheme{defaultScheme ? ` (${defaultScheme.name})` : ''}
          </option>
          {workspace.schemes.map((scheme) => (
            <option key={scheme.id} value={scheme.id}>
              {scheme.name} · {scheme.components.length} components
            </option>
          ))}
        </select>
      </Field>
      <div className="stack-sm" style={{ marginTop: 8 }}>
        <label className="row small" style={{ gap: 8 }}>
          <input
            type="checkbox"
            className="checkbox"
            checked={includeInOverall}
            onChange={(event) => setIncludeInOverall(event.target.checked)}
          />
          Include this subject in overall results
        </label>
        {isNurseryOrKg(cls?.level) ? (
          <p className="hint">
            Nursery/KG classes may include OWOP in overall results only when the school chooses it.
          </p>
        ) : null}
      </div>
      <div className="card flat" style={{ padding: 12, marginTop: 8 }}>
        <strong className="small">
          <Users size={13} /> Teacher assignment
        </strong>
        <p className="hint">
          Your own subjects need no extra assignment. A teacher typed as a label never grants
          access; only verified active members can be assigned.
        </p>
        {membersLoading ? (
          <p className="hint" role="status">
            Loading verified teachers…
          </p>
        ) : canAssignVerified && verifiedTeachers.length > 0 ? (
          <Field label="Who teaches this subject?">
            <select
              className="select"
              value={assignment}
              onChange={(event) => setAssignment(event.target.value)}
              aria-label="Teacher assignment for new subject"
            >
              <option value="">I teach this subject (Class Teacher)</option>
              {verifiedTeachers.map((teacher) => (
                <option key={teacher.userId} value={teacher.userId}>
                  {teacher.name} ({teacher.email})
                </option>
              ))}
            </select>
          </Field>
        ) : canAssignVerified ? (
          <p className="hint">
            No verified Subject Teacher has accepted an invitation yet. Add the subject now; after
            they accept, assign it from My class or Subject Teachers.
          </p>
        ) : (
          <p className="hint">
            Verified teacher assignment becomes available after this shared class syncs and a
            Subject Teacher accepts an invitation.
          </p>
        )}
      </div>
      {error ? (
        <p className="error-text" role="alert" style={{ marginTop: 10 }}>
          <AlertTriangle size={13} /> {error}
        </p>
      ) : null}
    </Modal>
  );
}
