import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Skeleton } from './ui';
import { useSharedClasses } from '../app/hooks';
import { useGoogleReconnect } from '../cloud/useGoogleReconnect';

/** Clear, non-technical states for shared school records. */
export function SchoolRecordsNotice({ compact = false }: { compact?: boolean }) {
  const shared = useSharedClasses();
  const reconnect = useGoogleReconnect();
  if (shared.status === 'local-only') return null;
  if (shared.status === 'loading' || shared.loading) {
    return compact ? (
      <Skeleton lines={2} />
    ) : (
      <div className="card flat" aria-busy="true" aria-label="Loading school records">
        <Skeleton lines={3} />
      </div>
    );
  }
  if (shared.status === 'ready' && shared.classes.length > 0) return null;
  if (shared.status === 'empty') {
    return (
      <p className="hint">
        No shared classes are linked to this Google account yet. Ask the Class Teacher to invite
        you, then open this page again.
      </p>
    );
  }
  if (shared.status === 'invitation') {
    return (
      <div className="sync-banner warning" role="status">
        <strong>An invitation is waiting.</strong> Open Settings to accept it.
      </div>
    );
  }
  if (shared.status === 'offline') {
    return (
      <div className="sync-banner warning" role="status">
        <div>
          <strong>You are offline.</strong> Your marks on this device are safe. Submission status
          will refresh when the connection returns.
        </div>
        <button
          className="btn btn-sm"
          onClick={() => void shared.refresh({ force: true })}
          type="button"
        >
          <RefreshCw size={13} /> Try again
        </button>
      </div>
    );
  }
  if (shared.status === 'session-expired' || shared.status === 'sign-in-required') {
    return (
      <div className="sync-banner warning" role="status">
        <div>
          <strong>Google sign-in needs renewal for MaSBA.</strong> Your Gmail may still be signed
          in. Your work is safe on this device. Reconnect to load school records and continue sync.
        </div>
        <button className="btn btn-sm btn-primary" onClick={() => void reconnect()} type="button">
          Reconnect
        </button>
      </div>
    );
  }
  if (shared.status === 'permission') {
    return (
      <div className="sync-banner danger" role="alert">
        <div>
          <strong>School records are not available for this account.</strong> Ask the Class Teacher
          to check your class membership and subject assignment. Your local work is unchanged.
        </div>
      </div>
    );
  }
  return (
    <div className="sync-banner warning" role="status">
      <div>
        <AlertTriangle size={14} /> Could not load school records
        {shared.error ? `: ${shared.error}` : '.'}
      </div>
      <button
        className="btn btn-sm"
        onClick={() => void shared.refresh({ force: true })}
        type="button"
      >
        Try again
      </button>
    </div>
  );
}
