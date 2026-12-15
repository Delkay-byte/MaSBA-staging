import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useSync } from '../app/hooks';
import type { Notice } from '../cloud/collabGateway';

const SEEN_KEY = 'masba.notifications.seen';

/** System-wide notices: invitations, subject submissions and finalizations. */
export function NotificationBell() {
  const { collab, collabState } = useSync();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [seenAt, setSeenAt] = useState(() => {
    try {
      return localStorage.getItem(SEEN_KEY) ?? '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    if (collabState.status === 'local-only') return;
    let active = true;
    const load = async () => {
      try {
        const rows = await collab.notifications();
        if (active) setNotices(rows);
      } catch {
        // Offline or signed out: keep the previous list, never invent alerts.
      }
    };
    void load();
    const timer = setInterval(() => void load(), 20_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [collab, collabState.status]);

  if (collabState.status === 'local-only') return null;
  const unread = notices.filter((notice) => notice.at > seenAt).length;

  const markSeen = () => {
    const now = new Date().toISOString();
    setSeenAt(now);
    try {
      localStorage.setItem(SEEN_KEY, now);
    } catch {
      // Storage can be blocked; the session still works.
    }
  };

  return (
    <div className="notification-wrap">
      <button
        className="icon-btn"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        onClick={() => {
          setOpen((current) => !current);
          if (!open) markSeen();
        }}
        type="button"
      >
        <Bell size={16} />
        {unread ? <span className="notification-count">{unread > 9 ? '9+' : unread}</span> : null}
      </button>
      {open ? (
        <div className="notification-menu" role="menu" aria-label="Notifications">
          <div className="notification-head">
            <strong>Notifications</strong>
            <button className="btn btn-ghost btn-sm" onClick={() => setOpen(false)} type="button">
              Close
            </button>
          </div>
          {notices.length === 0 ? (
            <p className="muted small" style={{ padding: 12 }}>
              Nothing new. Invitations, submissions and finalizations appear here.
            </p>
          ) : (
            notices.map((notice) => (
              <button
                key={notice.id}
                className="notification-item"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  navigate(notice.route);
                }}
                type="button"
              >
                <span className={`notification-dot ${notice.at > seenAt ? 'unread' : ''}`} />
                <span>
                  <strong>{notice.title}</strong>
                  <span className="muted small">{notice.detail}</span>
                  <span className="faint small">{new Date(notice.at).toLocaleString()}</span>
                </span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
