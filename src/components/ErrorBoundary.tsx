import { Component, type ErrorInfo, type ReactNode } from 'react';
import { exportFullBundle } from '../storage/db';
import { downloadBackupFile } from '../storage/backup-target';

interface ErrorBoundaryProps {
  children: ReactNode;
  onExportBackup?: () => Promise<void>;
}

interface ErrorBoundaryState {
  error: Error | null;
  backupStatus: string | null;
  exporting: boolean;
}

async function defaultExportBackup(): Promise<void> {
  const bundle = await exportFullBundle({ includeReplays: false });
  const stamp = new Date().toISOString().slice(0, 10);
  downloadBackupFile(`sidereroll-emergency-${stamp}.json`, JSON.stringify(bundle, null, 2));
}

/** Top-level crash guard: catches render errors so local IndexedDB data can still be exported or reloaded. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, backupStatus: null, exporting: false };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[Sidereroll] Unhandled render error:', error, info.componentStack);
  }

  private handleReset = (): void => {
    this.setState({ error: null, backupStatus: null, exporting: false });
  };

  private handleExport = async (): Promise<void> => {
    if (this.state.exporting) return;
    this.setState({ exporting: true, backupStatus: null });
    try {
      const exporter = this.props.onExportBackup ?? defaultExportBackup;
      await exporter();
      this.setState({ exporting: false, backupStatus: 'Emergency backup downloaded.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.setState({ exporting: false, backupStatus: `Backup failed: ${msg}` });
    }
  };

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    const { error, backupStatus, exporting } = this.state;
    return (
      <main className="forge-stack error-boundary" role="alert">
        <div className="card forge-stack">
          <h1 className="error-boundary__title">Something went wrong</h1>
          <p className="forge-muted error-boundary__copy">
            Sidereroll hit an unexpected display error. Your local data is still in this browser—you can download an
            emergency backup or reload.
          </p>
          <pre className="error-boundary__pre">{error.message || String(error)}</pre>
          <div className="forge-row gap-2 error-boundary__actions">
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              Reload
            </button>
            <button type="button" className="btn" onClick={this.handleReset}>
              Try again
            </button>
            <button type="button" className="btn" disabled={exporting} onClick={() => void this.handleExport()}>
              {exporting ? 'Exporting…' : 'Download emergency backup'}
            </button>
          </div>
          {backupStatus && (
            <p className="forge-muted text-sm error-boundary__copy" role="status">
              {backupStatus}
            </p>
          )}
        </div>
      </main>
    );
  }
}
