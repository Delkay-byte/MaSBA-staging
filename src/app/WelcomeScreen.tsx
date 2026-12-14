import { useState } from 'react';
import { CheckCircle2, Cloud, HardDrive, LockKeyhole, Loader2 } from 'lucide-react';
import { Brand, LogoMark } from '../components/Logo';
import { useToast } from '../app/ToastProvider';
import { useWorkspaceStore } from '../app/WorkspaceContext';
import { connectGoogle } from '../data/google/auth';
import { GoogleSheetsRepository } from '../data/google/sheetsRepository';

export function WelcomeScreen({ onEnter }: { onEnter: () => void }) {
  const store = useWorkspaceStore();
  const toast = useToast();
  const [busy, setBusy] = useState<'google' | 'local' | null>(null);
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

  const connect = async () => {
    if (!clientId) {
      toast(
        'Google Drive connection is not configured yet. The owner must add the OAuth client ID.',
        'warning',
      );
      return;
    }
    setBusy('google');
    try {
      const token = await connectGoogle(clientId);
      await store.connect(new GoogleSheetsRepository(token), 'google');
      toast('Connected to Google Drive.', 'success');
      onEnter();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not connect to Google Drive.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const useDevice = () => {
    setBusy('local');
    onEnter();
  };

  return (
    <div className="auth-screen">
      <section className="auth-visual" aria-label="About MaSBA">
        <Brand />
        <div>
          <h1 className="auth-title">Marks in. Positions out. Nothing lost.</h1>
          <p className="auth-copy mt-4">
            MaSBA keeps continuous assessment, terminal examination marks, subject positions and
            overall class positions in one place, so report-card entry stops being a second job.
          </p>
          <div className="auth-points mt-4">
            <div className="auth-point">
              <CheckCircle2 size={15} /> Works from your existing Excel workbook, without changing
              it.
            </div>
            <div className="auth-point">
              <CheckCircle2 size={15} /> Saves to a private file in your own Google Drive.
            </div>
            <div className="auth-point">
              <CheckCircle2 size={15} /> Keeps unsigned edits on this device and recovers them
              safely.
            </div>
            <div className="auth-point">
              <CheckCircle2 size={15} /> Never invents pass marks, grades or positions.
            </div>
          </div>
        </div>
        <p className="small faint">MaSBA · BloomCore Technologies · Built for real classrooms.</p>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <div className="row">
            <LogoMark size={46} />
            <div>
              <h2 style={{ fontSize: 24 }}>Welcome to MaSBA</h2>
              <p className="muted small">
                Assessment management for one teacher, one class at a time.
              </p>
            </div>
          </div>

          <div className="card stack">
            <div className="row">
              <LockKeyhole size={18} />
              <strong style={{ fontSize: 14 }}>Your records stay yours</strong>
            </div>
            <p className="small muted">
              MaSBA asks only for permission to manage its own data file in your Google Drive. It
              does not request access to your whole Drive. Access tokens are kept in memory and are
              never stored on this device.
            </p>
            <button
              className="btn btn-primary w-full"
              onClick={connect}
              disabled={busy !== null}
              type="button"
            >
              {busy === 'google' ? <Loader2 size={16} className="spin" /> : <Cloud size={16} />}
              Connect Google Drive
            </button>
            {!clientId ? (
              <p className="hint">
                Google connection is not configured in this build. Use this device now, or ask the
                owner to complete the Google Cloud setup.
              </p>
            ) : null}
          </div>

          <div className="card flat stack-sm">
            <button
              className="btn w-full"
              onClick={useDevice}
              disabled={busy !== null}
              type="button"
            >
              {busy === 'local' ? <Loader2 size={16} className="spin" /> : <HardDrive size={16} />}
              Continue on this device
            </button>
            <p className="hint">
              Records stay in this browser until you connect Google Drive. This is useful for setup
              and testing, but it is not a substitute for your Drive backup.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
