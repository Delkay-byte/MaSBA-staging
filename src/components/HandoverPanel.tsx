import { useState } from 'react';
import { useSync } from '../app/hooks';
import { useToast } from '../app/hooks';
import type { ClassMember, Handover, SharedClass } from '../cloud/collabGateway';

/**
 * Class Teacher handover: propose, accept, cancel and review history.
 * Authority never moves until the receiving teacher accepts.
 */
export function HandoverPanel({
  cls,
  members,
  loading = false,
  handovers,
  onChanged,
}: {
  cls: SharedClass;
  members: ClassMember[];
  loading?: boolean;
  handovers: Handover[];
  onChanged: () => void;
}) {
  const { collab } = useSync();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [toEmail, setToEmail] = useState('');
  const [disposition, setDisposition] = useState<'subject_teacher' | 'viewer' | 'revoke'>(
    'subject_teacher',
  );
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // Class Teacher identity comes from active membership records only. A
  // missing or duplicated record is reported, never silently repaired here.
  const classTeachers = members.filter(
    (member) => member.status === 'active' && member.role === 'class_teacher',
  );
  const current = classTeachers.length === 1 ? classTeachers[0] : undefined;
  const pending = handovers.filter((row) => row.status === 'pending');
  const history = handovers.filter((row) => row.status !== 'pending');

  const initiate = async () => {
    const consequences = [
      `Transfer Class Teacher responsibility for ${cls.name} to ${toEmail}?`,
      '',
      'They must accept before anything changes. You keep full authority until then.',
      `After acceptance your access becomes: ${disposition.replace('_', ' ')}.`,
    ].join('\n');
    if (!window.confirm(consequences)) return;
    setBusy(true);
    try {
      await collab.initiateHandover({
        classId: cls.classId,
        toEmail,
        previousTeacherDisposition: disposition,
        note,
      });
      toast('Handover proposed. The teacher must accept it.', 'success');
      setOpen(false);
      setToEmail('');
      setNote('');
      onChanged();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not propose the handover.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const accept = async (row: Handover) => {
    const confirmation = [
      `Accept Class Teacher responsibility for ${cls.name}?`,
      '',
      `You will manage this class. ${row.fromName} will keep: ${row.previousTeacherDisposition.replace('_', ' ')}.`,
    ].join('\n');
    if (!window.confirm(confirmation)) return;
    setBusy(true);
    try {
      await collab.acceptHandover(row._id);
      toast('You are now the Class Teacher for this class.', 'success');
      onChanged();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not accept.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack" style={{ marginTop: 10 }}>
      <div className="row-between small">
        <span>
          Class Teacher:{' '}
          {loading ? (
            <span role="status" className="muted">
              Loading…
            </span>
          ) : current ? (
            <strong>{current.name}</strong>
          ) : classTeachers.length > 1 ? (
            <strong className="error-text">
              {classTeachers.map((member) => member.name).join(', ')} (more than one active Class
              Teacher — needs review)
            </strong>
          ) : (
            <strong className="error-text">
              Not recorded — no active Class Teacher membership
            </strong>
          )}
        </span>
        {cls.role === 'class_teacher' ? (
          <button className="btn btn-sm" onClick={() => setOpen((value) => !value)} type="button">
            Transfer Class Teacher Responsibility
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="card flat stack">
          <p className="hint">
            The receiving teacher must accept. You keep full authority until they do. After the
            handover you keep only the access you choose here.
          </p>
          <div className="row">
            <input
              className="input"
              style={{ maxWidth: 260 }}
              placeholder="Receiving teacher email"
              aria-label={`Receiving teacher email for ${cls.name}`}
              value={toEmail}
              onChange={(event) => setToEmail(event.target.value)}
            />
            <select
              className="select"
              style={{ maxWidth: 220 }}
              aria-label={`Access kept by the previous Class Teacher in ${cls.name}`}
              value={disposition}
              onChange={(event) =>
                setDisposition(event.target.value as 'subject_teacher' | 'viewer' | 'revoke')
              }
            >
              <option value="subject_teacher">Keep as Subject Teacher</option>
              <option value="viewer">Keep as Viewer</option>
              <option value="revoke">Revoke class access</option>
            </select>
          </div>
          <input
            className="input"
            placeholder="Reason or note (optional)"
            aria-label="Handover note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="row">
            <button
              className="btn btn-primary btn-sm"
              disabled={busy || !toEmail.includes('@')}
              onClick={() => void initiate()}
              type="button"
            >
              Propose handover
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setOpen(false)} type="button">
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {pending.map((row) => (
        <div className="card flat row-between" key={row._id}>
          <span className="small">
            Pending: {row.fromName} to {row.toName}. Authority stays with {row.fromName} until
            accepted.
          </span>
          <span className="row">
            {row.canAccept ? (
              <button
                className="btn btn-sm btn-primary"
                disabled={busy}
                onClick={() => void accept(row)}
                type="button"
              >
                Accept
              </button>
            ) : null}
            {row.canCancel ? (
              <button
                className="btn btn-sm"
                disabled={busy}
                onClick={async () => {
                  try {
                    await collab.cancelHandover(row._id);
                    toast('Handover cancelled.', 'success');
                    onChanged();
                  } catch (error) {
                    toast(error instanceof Error ? error.message : 'Could not cancel.', 'error');
                  }
                }}
                type="button"
              >
                Cancel
              </button>
            ) : null}
          </span>
        </div>
      ))}
      {history.length ? (
        <details className="small muted">
          <summary>Handover history ({history.length})</summary>
          {history.map((row) => (
            <p key={row._id}>
              {row.fromName} to {row.toName}: {row.status}
              {row.acceptedAt ? ` on ${new Date(row.acceptedAt).toLocaleDateString()}` : ''}
            </p>
          ))}
        </details>
      ) : null}
    </div>
  );
}
