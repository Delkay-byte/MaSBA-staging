import { CheckCircle2, HardDrive } from 'lucide-react';
import { Brand, LogoMark } from '../components/Logo';

export function WelcomeScreen({ onEnter }: { onEnter: () => void }) {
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
              <CheckCircle2 size={15} /> Keeps working offline, with an outbox for cloud sync.
            </div>
            <div className="auth-point">
              <CheckCircle2 size={15} /> Optional Google Drive backups, never a second database.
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
              <HardDrive size={18} />
              <strong style={{ fontSize: 14 }}>Start on this device</strong>
            </div>
            <p className="small muted">
              Your records are saved in this browser first. Later you can sign in with Google in
              Settings for shared school records and Google Drive backup. There is no separate MaSBA
              account, password or registration form.
            </p>
            <button className="btn btn-primary w-full" onClick={onEnter} type="button">
              Continue on this device
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
