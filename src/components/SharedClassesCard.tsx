import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Users } from 'lucide-react';
import { listCollabOperations } from '../offline/offlineDb';
import type { ClassMember, PendingInvitation, SharedClass } from '../cloud/collabGateway';
import type { CollabOutboxRecord } from '../offline/types';
import { Badge, Card, CardHead } from './ui';
import { useSync } from '../app/hooks';
import { useToast } from '../app/hooks';
export function SharedClassesCard() {
  const { collab, collabState } = useSync();
  const toast = useToast();
  const [classes, setClasses] = useState<SharedClass[]>([]);
  const [invitations, setInvitations] = useState<PendingInvitation[]>([]);
  const [members, setMembers] = useState<Record<string, ClassMember[]>>({});
  const [problems, setProblems] = useState<CollabOutboxRecord[]>([]);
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
      const rows = await collab.members(classId);
      setMembers((current) => ({ ...current, [classId]: rows }));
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
              {collabState.pendingCount} queued · {collabState.conflictCount} conflict
            </Badge>
            <button className="btn btn-sm" onClick={() => void load()} type="button">
              <RefreshCw size={13} /> Refresh
            </button>
          </span>
        }
      />
      {error ? <p className="error-text">{error}</p> : null}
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
                      {cls.role === 'owner' &&
                      member.role !== 'owner' &&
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
