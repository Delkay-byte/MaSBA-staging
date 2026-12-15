import { useCallback, useEffect, useState } from 'react';
import { MessageSquare, Send } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/ui';
import { useSync } from '../app/hooks';
import { useToast } from '../app/hooks';
import type { ChatMessage, SharedClass } from '../cloud/collabGateway';

/** Teacher conversation per shared class, with polling and no token storage. */
export function MessagesPage() {
  const { collab, collabState } = useSync();
  const toast = useToast();
  const [classes, setClasses] = useState<SharedClass[]>([]);
  const [classId, setClassId] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (collabState.status === 'local-only') return;
    void collab
      .classes()
      .then((rows) => {
        setClasses(rows);
        setClassId((current) => current || rows[0]?.classId || '');
      })
      .catch((caught) =>
        setError(caught instanceof Error ? caught.message : 'Could not load classes.'),
      );
  }, [collab, collabState.status]);

  const load = useCallback(async () => {
    if (!classId) return;
    try {
      setMessages(await collab.messages(classId));
      setError('');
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
      {classes.length === 0 ? (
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
                  {cls.termName} · {cls.role}
                </span>
              </button>
            ))}
          </aside>
          <section className="chat-room" aria-label="Conversation">
            <div className="chat-messages" aria-live="polite">
              {messages.length === 0 ? (
                <p className="muted small">No messages yet. Start the conversation.</p>
              ) : (
                messages.map((message) => (
                  <div className={`chat-bubble ${message.mine ? 'mine' : ''}`} key={message.id}>
                    <span className="chat-meta">
                      {message.mine ? 'You' : message.senderName} ·{' '}
                      {new Date(message.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <p>{message.body}</p>
                  </div>
                ))
              )}
            </div>
            {error ? <p className="error-text">{error}</p> : null}
            <form
              className="chat-compose"
              onSubmit={async (event) => {
                event.preventDefault();
                if (!body.trim() || busy) return;
                setBusy(true);
                try {
                  await collab.sendMessage(classId, body);
                  setBody('');
                  await load();
                } catch (caught) {
                  toast(caught instanceof Error ? caught.message : 'Could not send.', 'error');
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label className="sr-only" htmlFor="chat-input">
                Message
              </label>
              <input
                id="chat-input"
                className="input"
                placeholder="Write a message to the class teachers"
                value={body}
                maxLength={2000}
                onChange={(event) => setBody(event.target.value)}
              />
              <button className="btn btn-primary" disabled={busy || !body.trim()} type="submit">
                <Send size={14} /> Send
              </button>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
