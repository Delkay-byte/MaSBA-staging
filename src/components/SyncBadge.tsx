import { CloudOff, Cloud, Loader2, RefreshCw, TriangleAlert } from 'lucide-react';
import type { StoreState } from '../data/store';
import { Badge } from '../components/ui';

function timeLabel(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function SyncBadge({ state, onReconnect }: { state: StoreState; onReconnect?: () => void }) {
  const { status, lastSavedAt, mode } = state;
  const source = mode === 'google' ? 'Google Drive' : 'This device';

  if (status === 'auth-required') {
    return (
      <button
        className="btn btn-sm"
        onClick={onReconnect}
        type="button"
        title="Google authorisation expired"
      >
        <RefreshCw size={13} /> Reconnect
      </button>
    );
  }
  if (status === 'conflict') {
    return (
      <Badge tone="warning">
        <TriangleAlert size={12} /> Sync conflict
      </Badge>
    );
  }
  if (status === 'offline') {
    return (
      <Badge tone="warning">
        <CloudOff size={12} /> Offline · retrying
      </Badge>
    );
  }
  if (status === 'error') {
    return (
      <Badge tone="danger">
        <TriangleAlert size={12} /> Save failed
      </Badge>
    );
  }
  if (status === 'saving') {
    return (
      <Badge tone="blue">
        <Loader2 size={12} className="spin" /> Saving
      </Badge>
    );
  }
  if (status === 'pending') {
    return (
      <Badge tone="warning">
        <Cloud size={12} /> Unsaved on device
      </Badge>
    );
  }
  if (status === 'saved' && lastSavedAt) {
    return (
      <Badge tone="success">
        <Cloud size={12} /> Saved {timeLabel(lastSavedAt)}
        <span className="sync-source"> · {source}</span>
      </Badge>
    );
  }
  return (
    <Badge>
      <Cloud size={12} /> {source}
    </Badge>
  );
}
