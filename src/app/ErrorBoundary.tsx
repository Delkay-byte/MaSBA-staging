import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Download, RotateCcw } from 'lucide-react';
import { buildDiagnostics } from '../lib/diagnostics';
import { downloadTextFile } from '../domain/csv';

interface Props {
  children: ReactNode;
}
interface State {
  error: Error | null;
}

/**
 * Last-resort boundary. The workspace on this device is not cleared, and the
 * teacher can download redacted diagnostics for support.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // No remote service: keep the detail in memory for the diagnostic bundle.
    this.setState({ error: Object.assign(error, { componentStack: info.componentStack }) });
  }

  private download = () => {
    const bundle = buildDiagnostics({
      release: import.meta.env.VITE_APP_RELEASE ?? 'masba@local',
      status: 'crashed',
      mode: 'local',
      online: typeof navigator === 'undefined' ? true : navigator.onLine,
      pendingCount: 0,
      conflictCount: 0,
      rejectedCount: 0,
      error: this.state.error?.message ?? null,
      message: this.state.error?.stack ?? null,
    });
    downloadTextFile('masba-diagnostics.json', JSON.stringify(bundle, null, 2), 'application/json');
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="auth-screen">
        <section className="auth-panel">
          <div className="auth-card stack">
            <h1 className="row">
              <AlertTriangle size={20} /> MaSBA hit an unexpected error
            </h1>
            <p className="muted">
              Your saved records on this device were not cleared. Reload to continue, or download
              diagnostics for support.
            </p>
            <p className="hint">{this.state.error.message}</p>
            <div className="row">
              <button className="btn btn-primary" onClick={() => location.reload()} type="button">
                <RotateCcw size={15} /> Reload MaSBA
              </button>
              <button className="btn" onClick={this.download} type="button">
                <Download size={15} /> Download diagnostics
              </button>
            </div>
          </div>
        </section>
      </div>
    );
  }
}
