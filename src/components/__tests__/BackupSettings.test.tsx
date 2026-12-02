// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BackupSettings, type BackupControls } from '../BackupSettings';
import type { BackupStatus } from '../../state/store/backup';

afterEach(cleanup);

const status = (over: Partial<BackupStatus> = {}): BackupStatus => ({
  lastAt: null,
  target: null,
  folderName: null,
  permission: 'none',
  persisted: false,
  error: null,
  busy: false,
  folderSupported: true,
  ready: true,
  githubRepo: '',
  githubLastAt: null,
  githubError: null,
  includeReplays: true,
  ...over,
});

function controls(over: Partial<BackupControls> = {}): BackupControls {
  return {
    status: status(),
    onBackupNow: vi.fn(async () => ({ ok: true as const, target: 'download' as const, fileName: 'x.json' })),
    onChooseFolder: vi.fn(async () => null),
    onResumeFolder: vi.fn(async () => null),
    onClearFolder: vi.fn(async () => undefined),
    onRequestPersist: vi.fn(async () => true),
    onSetGithubRepo: vi.fn(async () => ({ ok: true as const })),
    onSetIncludeReplays: vi.fn(async () => undefined),
    onRestoreMerge: vi.fn(async () => undefined),
    onRestoreReplace: vi.fn(async () => ({ ok: true as const, summary: 'Restored 2 character(s).' })),
    ...over,
  };
}

function pickFile(text: string) {
  const input = document.querySelector<HTMLInputElement>('.backup-settings input[type="file"]')!;
  const file = new File([text], 'sidereroll-backup-2026-11-30.json', { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: async () => text });
  fireEvent.change(input, { target: { files: [file] } });
}

describe('BackupSettings', () => {
  it('shows the protection state and offers the folder picker', () => {
    render(<BackupSettings controls={controls()} />);
    expect(screen.getByText(/Browser may clear data/)).toBeTruthy();
    expect(screen.getByText('Choose backup folder...')).toBeTruthy();
    expect(screen.getByText('No backup yet.')).toBeTruthy();
  });

  it('hides the folder picker where the browser lacks it', () => {
    render(<BackupSettings controls={controls({ status: status({ folderSupported: false }) })} />);
    expect(screen.queryByText('Choose backup folder...')).toBeNull();
    expect(screen.getByText(/downloads a file instead/)).toBeTruthy();
  });

  it('offers "Resume backups" when the folder needs a click', () => {
    const c = controls({ status: status({ permission: 'prompt', folderName: 'Backups' }) });
    render(<BackupSettings controls={c} />);
    fireEvent.click(screen.getByText('Resume backups'));
    expect(c.onResumeFolder).toHaveBeenCalled();
  });

  it('Back up now calls the store action', async () => {
    const c = controls();
    render(<BackupSettings controls={c} />);
    fireEvent.click(screen.getByText('Back up now'));
    await waitFor(() => expect(c.onBackupNow).toHaveBeenCalled());
  });

  it('Replace needs an in-page confirmation and Merge goes straight to the import', async () => {
    const c = controls();
    render(<BackupSettings controls={c} />);
    pickFile('{"app":"dnd-forge"}');
    fireEvent.click(await screen.findByText('Replace everything...'));
    expect(c.onRestoreReplace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('No, go back'));
    fireEvent.click(screen.getByText('Replace everything...'));
    fireEvent.click(screen.getByText('Yes, replace everything'));
    await waitFor(() => expect(c.onRestoreReplace).toHaveBeenCalledWith('{"app":"dnd-forge"}'));
    expect(await screen.findByText('Restored 2 character(s).')).toBeTruthy();

    pickFile('{"app":"dnd-forge"}');
    fireEvent.click(await screen.findByText('Merge (add to what I have)'));
    await waitFor(() => expect(c.onRestoreMerge).toHaveBeenCalledWith('{"app":"dnd-forge"}'));
  });
});
