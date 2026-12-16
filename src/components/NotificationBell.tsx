import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useSync } from '../app/hooks';
import type { Notice } from '../cloud/collabGateway';
import { subscribeNotifications } from '../cloud/noticeBus';
import { useNotificationIdentity } from '../cloud/useNotificationIdentity';
import {
  isUnread,
  mergeSeen,
  seenStorage,
  selectedState,
  selectSeenSource,
  type SeenSource,
  type SeenState,
} from './notificationSeen';
import {
  positionNotificationMenu,
  safeAreaInsets,
  type MenuPosition,
} from './notificationPosition';

/**
 * System-wide notices: invitations, handovers, messages, submissions and
 * finalizations. "Seen" state is stored per Google account in this browser
 * profile (see `notificationSeen.ts`), so two accounts never share it.
 */
export function NotificationBell() {
  const { collab, collabState } = useSync();
  const active = collabState.status !== 'local-only';
  const identity = useNotificationIdentity(active);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const [seenSource, setSeenSource] = useState<SeenSource>(() =>
    selectSeenSource(identity, null, seenStorage()),
  );
  const [seen, setSeen] = useState<SeenState>(() => {
    const first = selectSeenSource(identity, null, seenStorage());
    return selectedState(first, seenStorage());
  });
  const sourceRef = useRef(seenSource);
  sourceRef.current = seenSource;
  const identityRef = useRef(identity);
  identityRef.current = identity;

  // A verified account switch (including sign-out) recomputes the source from
  // scratch; it never carries another account's selection forward.
  useEffect(() => {
    const next = selectSeenSource(identity, sourceRef.current, seenStorage());
    const previous = sourceRef.current;
    const same =
      next.kind === previous.kind &&
      (next.kind !== 'account' || previous.kind !== 'account' || next.key === previous.key);
    if (same) return;
    setSeenSource(next);
    setSeen(selectedState(next, seenStorage()));
  }, [identity]);

  const markSeen = useCallback((rows: Notice[]) => {
    if (rows.length === 0) return;
    const current = sourceRef.current;
    if (current.kind === 'pending' || current.kind === 'none') {
      // No verified account yet: keep this session's view only, save nothing.
      const merged = new Set(selectedState(current, seenStorage()) ?? []);
      rows.forEach((notice) => merged.add(notice.id));
      setSeen(Array.from(merged).slice(-400));
      return;
    }
    const result = mergeSeen(
      current,
      identityRef.current,
      rows.map((notice) => notice.id),
      seenStorage(),
    );
    setSeen(result.state);
  }, []);

  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    if (!active) return;
    let alive = true;
    const load = async () => {
      try {
        const rows = await collab.notifications();
        if (!alive) return;
        setNotices(rows);
        // While the panel is open, anything that arrives is already being looked at.
        if (openRef.current && rows.length > 0) markSeen(rows);
      } catch {
        // Offline or signed out: keep the previous list, never invent alerts.
      }
    };
    void load();
    const timer = setInterval(() => void load(), 15_000);
    const unsubscribe = subscribeNotifications(() => void load());
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [collab, active, markSeen]);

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

  const unreadIds = useMemo(
    () => notices.filter((notice) => isUnread(notice, seen)).map((notice) => notice.id),
    [notices, seen],
  );

  if (!active) return null;
  const unread = open ? 0 : unreadIds.length;

  return (
    <div className="notification-wrap" ref={wrapRef}>
      <button
        ref={bellRef}
        className="icon-btn"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        aria-controls="notification-panel"
        onClick={() => {
          const opening = !open;
          setOpen(opening);
          if (opening) markSeen(notices);
        }}
        type="button"
      >
        <Bell size={16} />
        {unread ? (
          <span className="notification-count" data-testid="notification-count">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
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
                  Nothing new. Invitations, handovers, class messages, submissions and finalizations
                  appear here.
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
                    <span
                      className={`notification-dot ${isUnread(notice, seen) ? 'unread' : ''}`}
                    />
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
