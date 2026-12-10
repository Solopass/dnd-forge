// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { installDialogPolyfill } from '../../__tests__/dialogPolyfill';
import { renderApp } from './appRenderHarness';

installDialogPolyfill();

describe('First-run welcome', () => {
  it('shows once, applies the role and layout, and does not come back', async () => {
    await renderApp({ role: 'dm', uiMode: 'classic', firstRun: true }, async () => {
      await screen.findByText('Welcome to Sidereroll');
    });
    fireEvent.click(screen.getByRole('button', { name: /playing a character/ }));
    fireEvent.click(screen.getByRole('button', { name: /Unified Command/ }));
    await waitFor(() => expect(screen.queryByText('Welcome to Sidereroll')).toBeNull());
    expect(localStorage.getItem('dnd-forge-table-role')).toBe('player');
    expect(localStorage.getItem('dnd-forge-ui-mode')).toBe('unified');
    expect(localStorage.getItem('sidereroll-first-run-done')).toBe('1');
    await screen.findByLabelText('Unified workspace navigation');
  });

  it('Skip keeps the defaults and sets the flag', async () => {
    await renderApp({ role: 'player', uiMode: 'classic', firstRun: true }, async () => {
      await screen.findByText('Welcome to Sidereroll');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(screen.queryByText('Welcome to Sidereroll')).toBeNull());
    expect(localStorage.getItem('dnd-forge-table-role')).toBe('player');
    expect(localStorage.getItem('dnd-forge-ui-mode')).toBe('classic');
    expect(localStorage.getItem('sidereroll-first-run-done')).toBe('1');
  });

  it('is not shown when the flag exists, and More opens Content & packs', async () => {
    await renderApp({ role: 'player', uiMode: 'classic' }, async () => {
      await screen.findByRole('button', { name: /More/ });
    });
    expect(screen.queryByText('Welcome to Sidereroll')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    expect(screen.getAllByRole('separator').length).toBe(3);
    fireEvent.click(screen.getByRole('menuitem', { name: /Content & packs/ }));
    await screen.findByRole('button', { name: 'SRD & DLC Packs' });
  });
});
