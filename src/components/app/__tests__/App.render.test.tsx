// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { normalize, renderApp, settle } from './appRenderHarness';

// Render snapshots of every layout/role combination App can reach.
// These guard the App.tsx split: moving code must not change the rendered DOM.

describe('App layouts render', () => {
  it('DM view', async () => {
    const { container } = await renderApp({ role: 'dm' }, async () => {
      await screen.findByLabelText('DM Studio navigation');
      await screen.findByText('Party & Sync');
    });
    expect(screen.getByRole('button', { name: 'DM' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Campaign Binder')).toBeTruthy();
    expect(normalize(container.innerHTML)).toMatchSnapshot();
  });

  it('Player x Beyond Classic, combat rail on', async () => {
    const { container } = await renderApp({ role: 'player', uiMode: 'classic' }, async () => {
      await screen.findByText('Combat Rail ON');
    });
    expect(screen.getByLabelText('Ability scores and combat vitals')).toBeTruthy();
    expect(screen.getByText('Actions & Sheet')).toBeTruthy();
    expect(normalize(container.innerHTML)).toMatchSnapshot();
  });

  it('Player x Beyond Classic, combat rail off', async () => {
    const { container } = await renderApp({ role: 'player', uiMode: 'classic' }, async () => {
      await screen.findByText('Combat Rail ON');
    });
    fireEvent.click(screen.getByText('Combat Rail ON'));
    await screen.findByText('Combat Rail OFF');
    await settle(container);
    expect(screen.queryByRole('tablist', { name: 'Right panel tabs' })).toBeNull();
    expect(normalize(container.innerHTML)).toMatchSnapshot();
  });

  it('Player x Unified Command, sheet view', async () => {
    const { container } = await renderApp({ role: 'player', uiMode: 'unified' }, async () => {
      await screen.findByLabelText('Unified workspace navigation');
    });
    expect(screen.getByText('Play Sheet')).toBeTruthy();
    expect(screen.getByText('Compendium / PDF')).toBeTruthy();
    expect(normalize(container.innerHTML)).toMatchSnapshot();
  });

  it('Player x Unified Command, VTT view', async () => {
    const { container } = await renderApp({ role: 'player', uiMode: 'unified' }, async () => {
      await screen.findByLabelText('Unified workspace navigation');
    });
    fireEvent.click(screen.getByText('Tactical VTT'));
    await screen.findByText('← Play Sheet');
    await settle(container);
    expect(normalize(container.innerHTML)).toMatchSnapshot();
  });

  it('Player x Modular Grid', async () => {
    const { container } = await renderApp({ role: 'player', uiMode: 'classic', modular: true }, async () => {
      await waitFor(() => expect(document.querySelector('.modular-shell')).not.toBeNull());
    });
    expect(screen.getByRole('button', { name: 'Modular Grid' }).getAttribute('aria-pressed')).toBe('true');
    expect(normalize(container.innerHTML)).toMatchSnapshot();
  });

  it('DM view, Tactical Battlemap section', async () => {
    const { container } = await renderApp({ role: 'dm' }, async () => {
      await screen.findByLabelText('DM Studio navigation');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tactical Battlemap', pressed: false }));
    await waitFor(() => expect(container.querySelector('.battlemap-scroll')).not.toBeNull());
    await settle(container);
    expect(normalize(container.innerHTML)).toMatchSnapshot();
  });

  it('Player x Beyond Classic, battlemap in the center stage', async () => {
    const { container } = await renderApp({ role: 'player', uiMode: 'classic' }, async () => {
      await screen.findByText('Combat Rail ON');
    });
    fireEvent.click(screen.getByText(/Active Battlemap/));
    await waitFor(() => expect(container.querySelector('.center-battlemap-slot .battlemap-scroll')).not.toBeNull());
    await settle(container);
    expect(normalize(container.innerHTML)).toMatchSnapshot();
  });
});
