import { useState } from 'react';
import { KeyRound, LockKeyhole } from 'lucide-react';
import { Brand, LogoMark } from '../components/Logo';
import { useAppLock } from './AppLockContext';

export function LockScreen() {
  const { unlock, lockNow } = useAppLock();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const ok = await unlock(pin);
      if (!ok) setError('That PIN is not correct.');
      setPin('');
    } catch {
      setError('Could not check the PIN. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-screen">
      <section className="auth-visual" aria-label="MaSBA">
        <Brand />
        <div>
          <h1 className="auth-title">Your records are locked.</h1>
          <p className="auth-copy mt-4">
            Enter your device PIN to continue. The PIN is checked on this device only. It is never
            sent to a server.
          </p>
        </div>
        <p className="small faint">MaSBA · BloomCore Technologies</p>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <div className="row">
            <LogoMark size={46} />
            <div>
              <h2 style={{ fontSize: 24 }}>MaSBA is locked</h2>
              <p className="muted small">Session locked after inactivity.</p>
            </div>
          </div>
          <div className="card stack">
            <label className="label" htmlFor="lock-pin">
              Device PIN
            </label>
            <input
              id="lock-pin"
              className="input"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={pin}
              autoFocus
              onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submit();
              }}
            />
            {error ? <p className="error-text">{error}</p> : null}
            <button
              className="btn btn-primary w-full"
              onClick={() => void submit()}
              disabled={busy}
              type="button"
            >
              <KeyRound size={16} /> Unlock
            </button>
            <button className="btn btn-ghost w-full" onClick={lockNow} type="button">
              <LockKeyhole size={15} /> Stay locked
            </button>
            <p className="hint">
              Forgot the PIN? Ask BloomCore support. Clearing browser data would also delete any
              unsynced marks.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
