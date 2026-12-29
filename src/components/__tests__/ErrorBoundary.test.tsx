// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../ErrorBoundary';

function Boom({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error('corrupt sheet state');
  return <div>Sheet loaded</div>;
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('catches render errors, offers emergency backup export, and recovers on Try again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onExportBackup = vi.fn(async () => {});
    const { rerender } = render(
      <ErrorBoundary onExportBackup={onExportBackup}>
        <Boom shouldThrow />
      </ErrorBoundary>
    );

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('corrupt sheet state')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Download emergency backup' }));
    await waitFor(() => expect(screen.getByText('Emergency backup downloaded.')).toBeTruthy());
    expect(onExportBackup).toHaveBeenCalledTimes(1);

    rerender(
      <ErrorBoundary onExportBackup={onExportBackup}>
        <Boom shouldThrow={false} />
      </ErrorBoundary>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Sheet loaded')).toBeTruthy();
  });

  it('reports backup export failures cleanly without crashing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onExportBackup = vi.fn(async () => {
      throw new Error('IDB locked');
    });
    render(
      <ErrorBoundary onExportBackup={onExportBackup}>
        <Boom shouldThrow />
      </ErrorBoundary>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Download emergency backup' }));
    await waitFor(() => expect(screen.getByText('Backup failed: IDB locked')).toBeTruthy());
  });
});
