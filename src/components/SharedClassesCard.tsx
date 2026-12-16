import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Users } from 'lucide-react';
import { listCollabOperations } from '../offline/offlineDb';
import type {
  ClassMember,
  ClassProgress,
  Handover,
  PendingInvitation,
  SharedClass,
} from '../cloud/collabGateway';
import type { CollabOutboxRecord } from '../offline/types';
import { Badge, Card, CardHead } from './ui';
import { HandoverPanel } from './HandoverPanel';
import { useSync } from '../app/hooks';
import { useToast } from '../app/hooks';
import { googleAuthLabel, useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';
export function SharedClassesCard() {
  const { collab, collabState } = useSync();
  const googleAuthStatus = useGoogleAuthStatus();
  const toast = useToast();
  const [classes, setClasses] = useState<SharedClass[]>([]);
  const [invitations, setInvitations] = useState<PendingInvitation[]>([]);
  const [members, setMembers] = useState<Record<string, ClassMember[]>>({});
  const [progress, setProgress] = useState<Record<string, ClassProgress>>({});
  const [handovers, setHandovers] = useState<Record<string, Handover[]>>({});
  const [problems, setProblems] = useState<CollabOutboxRecord[]>([]);
  const [queueSummary, setQueueSummary] = useState<{
    total: number;
    byType: Record<string, number>;
    duplicates: number;
    invalid: number;
    needsAttention: number;
  } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (collabState.status === 'local-only') return;
    setError('');
    try {
      const [sharedClasses, pending, queued] = await Promise.all([
        collab.classes(),
        collab.invitations(),
        listCollabOperations(),
      ]);
      setClasses(sharedClasses);
      setInvitations(pending);
      setProblems(queued.filter((row) => row.status === 'conflict' || row.status === 'rejected'));
      const seen = new Set<string>();
      let duplicates = 0;
      let invalid = 0;
      const byType: Record<string, number> = {};
      for (const row of queued) {
        const type = row.payload.entityType;
        byType[type] = (byType[type] ?? 0) + 1;
        if (!row.operationId || (type as string) === 'invalid' || !row.payload.classId)
          invalid += 1;
        else if (seen.has(row.operationId)) duplicates += 1;
        else seen.add(row.operationId);
      }
      setQueueSummary({
        total: queued.length,
        byType,
        duplicates,
        invalid,
        needsAttention: queued.filter(
          (row) => row.status === 'conflict' || row.status === 'rejected',
        ).length,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load shared classes.');
    }
  }, [collab, collabState.status]);
  useEffect(() => {
    void load();
  }, [load]);
  if (collabState.status === 'local-only') return null;
  const accept = async (invitationId: string) => {
    setBusy(true);
    try {
      await collab.acceptInvitation(invitationId);
      toast('Invitation accepted.', 'success');
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not accept.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const showMembers = async (classId: string) => {
    try {
      setMembers((current) => ({ ...current, [classId]: [] }));
      const [rows, classProgress, transfers] = await Promise.all([
        collab.members(classId),
        collab.progress(classId),
        collab.handovers(classId),
      ]);
      setMembers((current) => ({ ...current, [classId]: rows }));
      setHandovers((current) => ({ ...current, [classId]: transfers }));
      if (classProgress) setProgress((current) => ({ ...current, [classId]: classProgress }));
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not load members.', 'error');
    }
  };
  const revoke = async (classId: string, userId: string, name: string) => {
    if (
      !window.confirm(
        `Revoke ${name}'s access to this class? Queued work from them will be rejected.`,
      )
    ) {
      return;
    }
    try {
      await collab.revokeMember(classId, userId);
      toast('Access revoked.', 'success');
      await showMembers(classId);
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not revoke.', 'error');
    }
  };
  return (
    <Card className="mt-4" data-tour="settings-shared">
      <CardHead
        title="Shared classes"
        subtitle="School collaboration uses single-record operations, not whole-workspace replacement."
        actions={
          <span className="row">
            <Badge tone={collabState.conflictCount ? 'danger' : 'default'}>
              {collabState.pendingCount} queued collaboration changes · {collabState.conflictCount}{' '}
              conflict
            </Badge>
            <Badge tone={googleAuthStatus === 'signed-in' ? 'success' : 'warning'}>
              {googleAuthLabel(googleAuthStatus)}
            </Badge>
            <button className="btn btn-sm" onClick={() => void load()} type="button">
              <RefreshCw size={13} /> Refresh classes
            </button>
            <button
              className="btn btn-sm btn-primary"
              disabled={
                collabState.status === 'syncing' ||
                googleAuthStatus !== 'signed-in' ||
                collabState.pendingCount === 0
              }
              onClick={() => void collab.syncNow()}
              type="button"
            >
              Sync queued changes
            </button>
          </span>
        }
      />
      {googleAuthStatus !== 'signed-in' ? (
        <p className="hint">
          {googleAuthLabel(googleAuthStatus)}. Sign in with Google in Cloud Sync above to load
          shared classes and send queued collaboration changes. Queued changes stay safely on this
          device meanwhile.
        </p>
      ) : error ? (
        <p className="error-text">{error}</p>
      ) : null}
      {collabState.backlogPaused && collabState.pendingCount > 0 ? (
        <p className="hint" role="status">
          A large queued backlog is paused on this device. Review the counts below, then choose
          “Sync queued changes” when you are ready to send them in small groups. Nothing has been
          sent yet.
        </p>
      ) : null}
      {collabState.status === 'syncing' ? (
        <p className="hint" role="status">
          Uploading class changes: {collabState.syncCompleted} of {collabState.syncTotal} completed.
          MaSBA sends them in small groups and keeps anything that needs attention.
        </p>
      ) : collabState.pendingCount > 0 &&
        collabState.status !== 'idle' &&
        collabState.status !== 'pending' ? (
        <p className="hint" role="status">
          Upload paused. Your remaining {collabState.pendingCount} queued change(s) are still saved
          on this device. Sign in or reconnect, then choose “Sync queued changes”.
        </p>
      ) : null}
      {queueSummary && queueSummary.total > 0 ? (
        <div className="small muted stack-sm" style={{ marginBottom: 12 }}>
          <span>
            Queued on this device: {queueSummary.total} (
            {Object.entries(queueSummary.byType)
              .map(([type, count]) => `${count} ${type}`)
              .join(' · ')}
            )
          </span>
          <span>
            Needs attention: {queueSummary.needsAttention} · Duplicate IDs:{' '}
            {queueSummary.duplicates} · Incomplete: {queueSummary.invalid}. Nothing is deleted;
            conflicts and problems stay listed below.
          </span>
        </div>
      ) : null}
      {invitations.length ? (
        <div className="stack" style={{ marginBottom: 12 }}>
          <strong className="small">Pending invitations</strong>
          {invitations.map((invitation) => (
            <div className="card flat row-between" key={invitation._id}>
              <span className="small">
                {invitation.className} · invited by {invitation.inviterName} · {invitation.role}
              </span>
              <button
                className="btn btn-sm btn-primary"
                disabled={busy}
                onClick={() => void accept(invitation._id)}
                type="button"
              >
                Accept
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {classes.length ? (
        <div className="stack">
          <strong className="small">Classes you can access</strong>
          {classes.map((cls) => (
            <div className="card flat" key={cls.classId}>
              <div className="row-between">
                <span className="small">
                  {cls.name} · {cls.termName} · <Badge>{cls.role}</Badge>
                </span>
                <button
                  className="btn btn-sm"
                  onClick={() => void showMembers(cls.classId)}
                  type="button"
                >
                  <Users size={13} /> Members
                </button>
              </div>
              {cls.role === 'class_teacher' ? (
                <ClassAdminPanel
                  cls={cls}
                  members={members[cls.classId] ?? []}
                  progress={progress[cls.classId] ?? null}
                  onChanged={() => void showMembers(cls.classId)}
                />
              ) : null}
              <HandoverPanel
                cls={cls}
                members={members[cls.classId] ?? []}
                handovers={handovers[cls.classId] ?? []}
                onChanged={() => void showMembers(cls.classId)}
              />
              {members[cls.classId]?.length ? (
                <div className="stack" style={{ marginTop: 8 }}>
                  {members[cls.classId]!.map((member) => (
                    <div className="row-between small" key={member.userId}>
                      <span>
                        {member.name} <span className="muted">{member.email}</span>{' '}
                        <Badge tone={member.status === 'active' ? 'success' : 'warning'}>
                          {member.role} · {member.status}
                        </Badge>
                      </span>
                      {cls.role === 'class_teacher' &&
                      member.role !== 'class_teacher' &&
                      member.status === 'active' ? (
                        <button
                          className="btn btn-sm btn-danger"
                          onClick={() => void revoke(cls.classId, member.userId, member.name)}
                          type="button"
                        >
                          Revoke
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <p className="hint">No shared classes yet. Accept an invitation to join one.</p>
      )}
      {problems.length ? (
        <div className="stack" style={{ marginTop: 12 }}>
          <strong className="small">Changes needing attention</strong>
          {problems.map((row) => (
            <div className="card flat" key={row.operationId}>
              <p className="small">
                {row.status === 'conflict'
                  ? `Another teacher changed this record (server value ${row.currentValue ?? 'blank'}).`
                  : `The server rejected this change${row.lastError ? `: ${row.lastError}` : '.'} Your local copy is kept.`}
              </p>
              <div className="row">
                {row.status === 'conflict' ? (
                  <>
                    <button
                      className="btn btn-sm"
                      onClick={async () => {
                        await collab.resolve(row.operationId, 'keep-local');
                        await load();
                      }}
                      type="button"
                    >
                      Keep mine
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={async () => {
                        await collab.resolve(row.operationId, 'use-server');
                        await load();
                      }}
                      type="button"
                    >
                      Use server value
                    </button>
                  </>
                ) : (
                  <button
                    className="btn btn-sm"
                    onClick={async () => {
                      await collab.resolve(row.operationId, 'use-server');
                      await load();
                    }}
                    type="button"
                  >
                    Discard queued change
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

function ClassAdminPanel({
  cls,
  members,
  progress,
  onChanged,
}: {
  cls: SharedClass;
  members: ClassMember[];
  progress: ClassProgress | null;
  onChanged: () => void;
}) {
  const { collab } = useSync();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'subject_teacher' | 'viewer'>('subject_teacher');
  const [subjectId, setSubjectId] = useState('');
  const [memberId, setMemberId] = useState('');
  const [busy, setBusy] = useState(false);

  const invite = async () => {
    setBusy(true);
    try {
      await collab.inviteTeacher(cls.classId, email.trim(), role, {
        view: true,
        enterMarks: role === 'subject_teacher',
        edit: false,
        finalize: role === 'subject_teacher',
      });
      setEmail('');
      toast('Invitation created. The teacher must accept it.', 'success');
      onChanged();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not invite.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const assign = async () => {
    setBusy(true);
    try {
      await collab.assignTeacher(subjectId, memberId, true, false);
      toast('Subject assigned.', 'success');
      onChanged();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not assign.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const activeMembers = members.filter(
    (member) => member.status === 'active' && member.role !== 'class_teacher',
  );
  const subjects = progress?.subjects ?? [];

  return (
    <div
      className="stack"
      style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 10 }}
    >
      <strong className="small">Class Teacher controls</strong>
      <div className="row">
        <input
          className="input"
          style={{ maxWidth: 240 }}
          placeholder="Teacher email"
          aria-label={`Teacher email for ${cls.name}`}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <select
          className="select"
          style={{ maxWidth: 130 }}
          aria-label={`Role for ${cls.name}`}
          value={role}
          onChange={(event) => setRole(event.target.value as 'subject_teacher' | 'viewer')}
        >
          <option value="subject_teacher">Subject teacher</option>
          <option value="viewer">Viewer</option>
        </select>
        <button
          className="btn btn-sm"
          disabled={busy || !email.includes('@')}
          onClick={() => void invite()}
          type="button"
        >
          Invite
        </button>
      </div>
      {subjects.length && activeMembers.length ? (
        <div className="row">
          <select
            className="select"
            style={{ maxWidth: 220 }}
            aria-label={`Subject to assign in ${cls.name}`}
            value={subjectId}
            onChange={(event) => setSubjectId(event.target.value)}
          >
            <option value="">Choose subject</option>
            {subjects.map((subject) => (
              <option key={subject.subjectId} value={subject.subjectId}>
                {subject.name}
              </option>
            ))}
          </select>
          <select
            className="select"
            style={{ maxWidth: 200 }}
            aria-label={`Teacher to assign in ${cls.name}`}
            value={memberId}
            onChange={(event) => setMemberId(event.target.value)}
          >
            <option value="">Choose teacher</option>
            {activeMembers.map((member) => (
              <option key={member.userId} value={member.userId}>
                {member.name}
              </option>
            ))}
          </select>
          <button
            className="btn btn-sm"
            disabled={busy || !subjectId || !memberId}
            onClick={() => void assign()}
            type="button"
          >
            Assign subject
          </button>
        </div>
      ) : null}
    </div>
  );
}
