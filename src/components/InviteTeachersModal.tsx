import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, UserPlus } from 'lucide-react';
import { Field, Modal } from './ui';
import { useSharedClasses, useSync, useToast } from '../app/hooks';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';
import type { ClassMember, SharedClass } from '../cloud/collabGateway';

export interface InviteTeachersModalProps {
  open: boolean;
  classId: string | null;
  className?: string;
  onClose: () => void;
  onInvited?: (email: string) => void;
}

/**
 * Teacher invitations are available directly from class setup and the
 * dashboard. The class must be synced to the backend first so the invitation
 * is issued against its authoritative class record.
 */
export function InviteTeachersModal({
  open,
  classId,
  className,
  onClose,
  onInvited,
}: InviteTeachersModalProps) {
  const { collab, engine, collabState } = useSync();
  const sharedClasses = useSharedClasses();
  const googleAuthStatus = useGoogleAuthStatus();
  const toast = useToast();
  const [cloudClass, setCloudClass] = useState<SharedClass | null>(null);
  const [members, setMembers] = useState<ClassMember[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'subject_teacher' | 'viewer'>('subject_teacher');
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const signedIn = googleAuthStatus === 'signed-in' && collabState.status !== 'local-only';

  const resolveCloudClass = useCallback(async () => {
    if (!classId || !signedIn) return;
    setPreparing(true);
    setError('');
    try {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const cached = sharedClasses.classes.find((row) => row.clientId === classId);
        if (cached) {
          setCloudClass(cached);
          return;
        }
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 350));
        try {
          await engine.syncNow();
        } catch {
          // Retry; the class snapshot may still be queued.
        }
        try {
          const rows = await collab.classes();
          const found = rows.find((row) => row.clientId === classId);
          if (found) {
            setCloudClass(found);
            await sharedClasses.refresh({ force: true });
            return;
          }
        } catch {
          // Offline or signed out; the loop ends with a clear message.
        }
      }
      setError(
        'This class is not visible in shared classes yet. Check cloud sync and your Google sign-in, then try again.',
      );
    } finally {
      setPreparing(false);
    }
  }, [classId, signedIn, sharedClasses, engine, collab]);

  useEffect(() => {
    if (!open) return;
    setEmail('');
    setRole('subject_teacher');
    setMessage('');
    setError('');
    setMembers([]);
    setCloudClass(
      classId ? (sharedClasses.classes.find((row) => row.clientId === classId) ?? null) : null,
    );
    if (classId && signedIn) void resolveCloudClass();
    // Re-run only when the dialog opens for a class.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, classId]);

  useEffect(() => {
    if (!open || !cloudClass) return;
    let cancelled = false;
    void collab
      .members(cloudClass.classId)
      .then((rows) => {
        if (!cancelled) setMembers(rows);
      })
      .catch(() => {
        if (!cancelled) setMembers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, cloudClass, collab]);

  const invite = async () => {
    if (!cloudClass) return;
    const target = email.trim().toLowerCase();
    if (!target || !target.includes('@')) {
      setError('Enter a valid teacher email address.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await collab.inviteTeacher(cloudClass.classId, target, role, {
        view: true,
        enterMarks: role === 'subject_teacher',
        edit: false,
        finalize: role === 'subject_teacher',
      });
      setMessage(
        `Invitation created for ${target}. The teacher must sign in once and accept it before you can assign subjects.`,
      );
      toast('Invitation created. The teacher must accept it.', 'success');
      onInvited?.(target);
      setEmail('');
      try {
        setMembers(await collab.members(cloudClass.classId));
      } catch {
        // Keep the invitation confirmation; member refresh is optional.
      }
      await sharedClasses.refresh({ force: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create the invitation.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Invite teachers"
      description={
        className
          ? `Invite another teacher to ${className}. They will only see classes you share with them.`
          : 'Invite another teacher to the active class.'
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} type="button">
            Close
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void invite()}
            disabled={busy || !signedIn || !cloudClass}
            type="button"
          >
            <UserPlus size={14} /> {busy ? 'Sending…' : 'Send invitation'}
          </button>
        </>
      }
    >
      {!signedIn ? (
        <div className="attention-callout" role="status">
          <div>
            <strong>Sign in with Google to invite teachers.</strong>
            <p className="small">
              Teacher invitations use shared classes and an email address for an existing MaSBA
              account. Your local class and learner records stay safe while you are signed out.
            </p>
          </div>
        </div>
      ) : preparing && !cloudClass ? (
        <div className="attention-callout" role="status">
          <div>
            <strong>Preparing this class for sharing…</strong>
            <p className="small">Syncing the class to school records before sending invitations.</p>
          </div>
        </div>
      ) : !cloudClass ? (
        <div className="stack-sm">
          <div className="attention-callout" role="status">
            <div>
              <strong>This class is not ready for invitations yet.</strong>
              <p className="small">
                {error ||
                  'Make sure cloud sync is connected, then retry. The invitation is created only after the class exists in school records.'}
              </p>
            </div>
          </div>
          <button className="btn btn-sm" onClick={() => void resolveCloudClass()} type="button">
            <RefreshCw size={13} /> Retry class sync
          </button>
        </div>
      ) : (
        <>
          <Field label="Teacher email" hint="They must have signed in to MaSBA at least once.">
            <input
              className="input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="teacher@example.com"
              autoFocus
            />
          </Field>
          <Field label="Role">
            <select
              className="select"
              value={role}
              onChange={(event) => setRole(event.target.value as 'subject_teacher' | 'viewer')}
            >
              <option value="subject_teacher">Subject teacher</option>
              <option value="viewer">Viewer (read-only)</option>
            </select>
          </Field>
          <p className="hint">
            Invited teachers must accept the invitation. Only active, verified Subject Teacher
            members can be assigned a subject. Class Teacher administration stays with you.
          </p>
          {message ? (
            <p className="attention-success small" role="status">
              {message}
            </p>
          ) : null}
          {error ? (
            <p className="error-text small" role="alert">
              <AlertTriangle size={13} /> {error}
            </p>
          ) : null}
          {members.length > 0 ? (
            <div className="stack-sm mt-2">
              <strong className="small">Current teachers in this class</strong>
              {members.map((member) => (
                <span className="small" key={member.userId}>
                  {member.name} <span className="muted">{member.email}</span> · {member.role} ·{' '}
                  {member.status}
                </span>
              ))}
            </div>
          ) : null}
        </>
      )}
    </Modal>
  );
}
