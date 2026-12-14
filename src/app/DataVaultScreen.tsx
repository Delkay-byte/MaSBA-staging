import { useState } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { Brand, LogoMark } from '../components/Logo';
import { useAppLock } from './AppLockContext';

/** Gate for the high-entropy passphrase that encrypts local learner records. */
export function DataVaultScreen() {
  const { vaultPresent, unlockData, createDataVault } = useAppLock();
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      if (vaultPresent) {
        if (!(await unlockData(passphrase))) setError('That recovery passphrase is not correct.');
      } else {
        if (passphrase !== confirm) {
          setError('The two entries do not match.');
          return;
        }
        await createDataVault(passphrase);
      }
      setPassphrase('');
      setConfirm('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update local encryption.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-screen">
      <section className="auth-visual" aria-label="MaSBA">
        <Brand />
        <div>
          <h1 className="auth-title">
            {vaultPresent ? 'Unlock local encryption.' : 'Protect this device.'}
          </h1>
          <p className="auth-copy mt-4">
            {vaultPresent
              ? 'Enter the recovery passphrase you created on this device. It never leaves the browser.'
              : 'Create a long recovery passphrase. It encrypts learner records saved on this device. Store it safely: if you forget it, recovery is only possible from an authorised cloud backup.'}
          </p>
        </div>
        <p className="small faint">MaSBA · BloomCore Technologies</p>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <div className="row">
            <LogoMark size={46} />
            <div>
              <h2 style={{ fontSize: 24 }}>
                {vaultPresent ? 'Local records are encrypted' : 'Enable encryption at rest'}
              </h2>
              <p className="muted small">AES-GCM with a passphrase-derived wrapping key.</p>
            </div>
          </div>
          <div className="card stack">
            <label className="label" htmlFor="vault-passphrase">
              Recovery passphrase
            </label>
            <input
              id="vault-passphrase"
              className="input"
              type="password"
              autoComplete="off"
              value={passphrase}
              autoFocus
              onChange={(event) => setPassphrase(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submit();
              }}
            />
            {!vaultPresent ? (
              <>
                <label className="label" htmlFor="vault-confirm">
                  Confirm passphrase
                </label>
                <input
                  id="vault-confirm"
                  className="input"
                  type="password"
                  autoComplete="off"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void submit();
                  }}
                />
              </>
            ) : null}
            {error ? <p className="error-text">{error}</p> : null}
            <button
              className="btn btn-primary w-full"
              onClick={() => void submit()}
              disabled={busy || !passphrase}
              type="button"
            >
              {vaultPresent ? <KeyRound size={16} /> : <ShieldCheck size={16} />}
              {vaultPresent ? 'Unlock local records' : 'Create encrypted vault'}
            </button>
            <p className="hint">
              This does not protect records while MaSBA is unlocked, from malware, or from browser
              extensions.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
