import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CheckCheck, Clock, MessageSquare, Send, TriangleAlert } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { EmptyState, Skeleton } from '../components/ui';
import { SchoolRecordsNotice } from '../components/SchoolRecordsNotice';
import { useSharedClasses, useSync } from '../app/hooks';
import { useToast } from '../app/hooks';
import type { ChatMessage, SharedClass } from '../cloud/collabGateway';
import { refreshNotifications } from '../cloud/noticeBus';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';
import { useGoogleReconnect } from '../cloud/useGoogleReconnect';

type Delivery = 'sending' | 'sent' | 'delivered' | 'failed';

interface LocalMessage {
  localId: string;
  body: string;
  createdAt: string;
  delivery: Delivery;
}

/** Teacher conversation per shared class, with polling and no token storage. */
export function MessagesPage() {
  const { collab, collabState } = useSync();
  const toast = useToast();
  const googleAuthStatus = useGoogleAuthStatus();
  const reconnect = useGoogleReconnect();
  const sharedClasses = useSharedClasses();
  const signedIn = googleAuthStatus === 'signed-in';
  const [fallbackClasses, setFallbackClasses] = useState<SharedClass[]>([]);
  const classes = sharedClasses.status === 'local-only' ? fallbackClasses : sharedClasses.classes;
  const [classId, setClassId] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<LocalMessage[]>([]);
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const sendingRef = useRef(false);

  useEffect(() => {
    // When this page is rendered outside SharedClassesProvider (for example in
    // an isolated component test), keep working with the collaboration gateway.
    if (sharedClasses.status !== 'local-only' || collabState.status === 'local-only') return;
    let active = true;
    void collab
      .classes()
      .then((rows) => {
        if (active) setFallbackClasses(rows);
      })
      .catch((caught) => {
        if (active) setError(caught instanceof Error ? caught.message : 'Could not load classes.');
      });
    return () => {
      active = false;
    };
  }, [collab, collabState.status, sharedClasses.status]);
  useEffect(() => {
    if (!classes.length) return;
    setClassId((current) =>
      current && classes.some((row) => row.classId === current) ? current : classes[0]!.classId,
    );
  }, [classes]);

  const load = useCallback(async () => {
    if (!classId) return;
    try {
      const rows = await collab.messages(classId);
      setMessages(rows);
      setError('');
      // Optimistic copies confirmed by the server list are now delivered.
      setPending((current) =>
        current.filter(
          (local) =>
            local.delivery === 'failed' || !rows.some((row) => row.body === local.body && row.mine),
        ),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load messages.');
    }
  }, [classId, collab]);

  useEffect(() => {
    void load();
    if (!classId) return;
    const timer = setInterval(() => void load(), 8000);
    return () => clearInterval(timer);
  }, [classId, load]);

  const deliver = async (local: LocalMessage) => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setPending((current) =>
      current.map((row) => (row.localId === local.localId ? { ...row, delivery: 'sending' } : row)),
    );
    try {
      await collab.sendMessage(classId, local.body);
      setPending((current) =>
        current.map((row) => (row.localId === local.localId ? { ...row, delivery: 'sent' } : row)),
      );
      // A sent message is a notice for the other class members; refresh the bell now.
      refreshNotifications();
      await load();
    } catch (caught) {
      setPending((current) =>
        current.map((row) =>
          row.localId === local.localId ? { ...row, delivery: 'failed' } : row,
        ),
      );
      toast(caught instanceof Error ? caught.message : 'Could not send the message.', 'error');
    } finally {
      sendingRef.current = false;
    }
  };

  if (collabState.status === 'local-only') {
    return (
      <>
        <PageHeader title="Messages" subtitle="Teacher conversations for shared classes." />
        <EmptyState
          icon={<MessageSquare size={22} />}
          title="Shared classes are not configured"
          description="Connect Google and join a shared class to message its teachers."
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Messages"
        subtitle="A private conversation for the teachers who share a class. Messages are stored with that class."
      />
      {!signedIn ? (
        <div className="sync-banner warning chat-auth-notice" role="status">
          <div>
            {googleAuthStatus === 'expired'
              ? 'MaSBA needs you to reconnect Google sign-in before messages can be sent. Your Gmail may still be signed in, and your draft is safe on this device. Reconnect here and continue.'
              : 'You are not signed in, so messages cannot be sent yet. Sign in with Google to message the teachers who share this class.'}
          </div>
          <button className="btn btn-sm btn-primary" onClick={() => void reconnect()} type="button">
            Reconnect
          </button>
        </div>
      ) : null}
      {sharedClasses.status !== 'ready' && classes.length === 0 ? (
        sharedClasses.status === 'loading' || sharedClasses.loading ? (
          <Skeleton lines={4} />
        ) : (
          <SchoolRecordsNotice />
        )
      ) : classes.length === 0 ? (
        <EmptyState
          icon={<MessageSquare size={22} />}
          title="No shared class yet"
          description="Accept an invitation in Settings to start a conversation with its teachers."
        />
      ) : (
        <div className="chat-layout">
          <aside className="chat-classes" aria-label="Conversations">
            {classes.map((cls) => (
              <button
                key={cls.classId}
                className={`chat-class ${cls.classId === classId ? 'active' : ''}`}
                onClick={() => setClassId(cls.classId)}
                type="button"
              >
                <strong>{cls.name}</strong>
                <span className="muted small">
                  {cls.termName} Â· {cls.role}
                </span>
              </button>
            ))}
          </aside>
          <section className="chat-room" aria-label="Conversation">
            <div className="chat-messages" aria-live="polite">
              {messages.length === 0 && pending.length === 0 ? (
                <p className="muted small">No messages yet. Start the conversation.</p>
              ) : null}
              {messages.map((message) => (
                <div className={`chat-bubble ${message.mine ? 'mine' : ''}`} key={message.id}>
                  <span className="chat-meta">
                    {message.mine ? 'You' : message.senderName} Â·{' '}
                    {new Date(message.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    {message.mine ? (
                      <span className="chat-tick" title="Delivered to the class conversation">
                        <CheckCheck size={14} aria-label="Delivered" />
                      </span>
                    ) : null}
                  </span>
                  <p>{message.body}</p>
                </div>
              ))}
              {pending.map((local) => (
                <div className="chat-bubble mine" key={local.localId}>
                  <span className="chat-meta">
                    You Â·{' '}
                    {new Date(local.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    {local.delivery === 'sending' ? (
                      <span className="chat-tick" title="Sending">
                        <Clock size={14} aria-label="Sending" />
                      </span>
                    ) : local.delivery === 'sent' ? (
                      <span className="chat-tick" title="Sent">
                        <Check size={14} aria-label="Sent" />
                      </span>
                    ) : local.delivery === 'failed' ? (
                      <span className="chat-tick failed" title="Not sent">
                        <TriangleAlert size={14} aria-label="Not sent" />
                      </span>
                    ) : (
                      <span className="chat-tick" title="Delivered">
                        <CheckCheck size={14} aria-label="Delivered" />
                      </span>
                    )}
                  </span>
                  <p>{local.body}</p>
                  {local.delivery === 'failed' ? (
                    <button
                      className="btn btn-sm"
                      type="button"
                      disabled={!signedIn}
                      onClick={() => void deliver(local)}
                    >
                      Try sending again
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
            {error ? <p className="error-text chat-error">{error}</p> : null}
            <form
              className="chat-compose"
              onSubmit={async (event) => {
                event.preventDefault();
                if (!body.trim() || !signedIn) return;
                const local: LocalMessage = {
                  localId: `local-${crypto.randomUUID()}`,
                  body: body.trim(),
                  createdAt: new Date().toISOString(),
                  delivery: 'sending',
                };
                setBody('');
                setPending((current) => [...current, local]);
                await deliver(local);
              }}
            >
              <label className="sr-only" htmlFor="chat-input">
                Message
              </label>
              <input
                id="chat-input"
                className="input"
                placeholder={
                  signedIn
                    ? 'Write a message to the class teachers'
                    : 'Sign in in Settings to send messages'
                }
                value={body}
                maxLength={2000}
                onChange={(event) => setBody(event.target.value)}
              />
              <button
                className="btn btn-primary"
                disabled={!signedIn || !body.trim()}
                type="submit"
              >
                <Send size={14} /> Send
              </button>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
