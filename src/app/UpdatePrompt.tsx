import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, WifiOff, X } from 'lucide-react';

/** Safe update prompt: a new version is never activated without the teacher's choice. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh && !offlineReady) return null;
  return (
    <div className="sync-banner warning" role="status">
      <div>
        {needRefresh
          ? 'A new version of MaSBA is ready. Reload when you are not in the middle of entering marks.'
          : 'MaSBA is ready to open without the internet.'}
      </div>
      <div className="row">
        {needRefresh ? (
          <button
            className="btn btn-sm btn-primary"
            onClick={() => void updateServiceWorker(true)}
            type="button"
          >
            <RefreshCw size={13} /> Reload
          </button>
        ) : null}
        <button
          className="btn btn-sm"
          onClick={() => {
            setNeedRefresh(false);
            setOfflineReady(false);
          }}
          type="button"
        >
          <X size={13} /> Later
        </button>
      </div>
    </div>
  );
}

/** Honest offline state: local work is kept; nothing claims to be cloud-saved. */
export function OfflineBanner() {
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;
  if (!offline) return null;
  return (
    <div className="sync-banner warning" role="status">
      <div>
        <WifiOff size={14} style={{ verticalAlign: '-2px' }} /> You are offline. Marks are saved on
        this device and will sync when the connection returns.
      </div>
    </div>
  );
}
