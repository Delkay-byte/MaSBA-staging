import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useSync } from '../app/hooks';
import type { Notice } from '../cloud/collabGateway';
import {
  positionNotificationMenu,
  safeAreaInsets,
  type MenuPosition,
} from './notificationPosition';

const SEEN_KEY = 'masba.notifications.seen';

/** System-wide notices: invitations, subject submissions and finalizations. */
export function NotificationBell() {
  const { collab, collabState } = useSync();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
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

  const updatePosition = useCallback(() => {
    const anchor = wrapRef.current?.getBoundingClientRect();
    if (!anchor) return;
    setPosition(
      positionNotificationMenu(
        anchor,
        { width: window.innerWidth, height: window.innerHeight },
        safeAreaInsets(),
      ),
    );
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    bellRef.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    updatePosition();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, close, updatePosition]);

  // Focus only after the portal exists, otherwise the first render has no panel.
  useEffect(() => {
    if (open && position) menuRef.current?.querySelector<HTMLElement>('button')?.focus();
  }, [open, position]);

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
    <div className="notification-wrap" ref={wrapRef}>
      <button
        ref={bellRef}
        className="icon-btn"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        aria-controls="notification-panel"
        onClick={() => {
          setOpen((current) => !current);
          if (!open) markSeen();
        }}
        type="button"
      >
        <Bell size={16} />
        {unread ? <span className="notification-count">{unread > 9 ? '9+' : unread}</span> : null}
      </button>
      {open && position
        ? createPortal(
            <div
              ref={menuRef}
              className="notification-menu"
              id="notification-panel"
              role="menu"
              aria-label="Notifications"
              style={{
                left: position.left,
                top: position.top,
                width: position.width,
                maxHeight: position.maxHeight,
              }}
            >
              <div className="notification-head">
                <strong>Notifications</strong>
                <button className="btn btn-ghost btn-sm" onClick={close} type="button">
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
                      close();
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
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
