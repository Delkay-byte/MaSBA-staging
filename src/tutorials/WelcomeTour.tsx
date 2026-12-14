import { GraduationCap, X } from 'lucide-react';
import { useTutorial } from './hooks';

/** First-login introduction. Never blocks the application. */
export function WelcomeTour() {
  const { showWelcome, dismissWelcome } = useTutorial();
  if (!showWelcome) return null;
  return (
    <div className="welcome-backdrop">
      <div className="welcome-card" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
        <button
          className="tutorial-close"
          onClick={() => dismissWelcome({})}
          type="button"
          aria-label="Close welcome"
        >
          <X size={16} />
        </button>
        <span className="welcome-icon">
          <GraduationCap size={24} />
        </span>
        <h2 id="welcome-title">Welcome to MaSBA!</h2>
        <p>
          MaSBA helps you organise your classes, enter students&apos; marks, calculate results and
          understand how your learners are performing.
        </p>
        <p className="muted">Let&apos;s take a quick tour so you know where everything is.</p>
        <div className="welcome-actions">
          <button
            className="btn btn-primary"
            onClick={() => dismissWelcome({ startTour: true })}
            type="button"
          >
            Start tutorial
          </button>
          <button className="btn" onClick={() => dismissWelcome({})} type="button">
            Skip for now
          </button>
        </div>
        <p className="hint">
          You can reopen every tutorial later from <strong>Help</strong>.
        </p>
      </div>
    </div>
  );
}
