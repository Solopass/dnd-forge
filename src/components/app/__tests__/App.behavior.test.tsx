// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { db } from '../../../storage/db';
import { SEED_ENCOUNTER } from '../../../state/seed';
import { ACTIVE_LAYOUT_STORAGE_KEY, BUILTIN_LAYOUT_PRESETS } from '../../../engine/layout-engine';
import { renderApp } from './appRenderHarness';

describe('Player view hides DM detail', () => {
  it('Player x Modular Grid mini battlemap hides monster HP bars', async () => {
    const preset = structuredClone(BUILTIN_LAYOUT_PRESETS[0]!);
    for (const w of preset.widgets) if (w.id === 'mini_vtt') w.visible = true;
    localStorage.setItem(ACTIVE_LAYOUT_STORAGE_KEY, JSON.stringify(preset));
    const pc = SEED_ENCOUNTER.combatants[0]!;
    await db.encounters.put({
      ...SEED_ENCOUNTER,
      combatants: [pc, { ...pc, id: 'mon-goblin-01', name: 'Goblin', kind: 'monster', hp: { current: 7, max: 7, temp: 0 }, ac: 15 }],
    });
    const { container } = await renderApp({ role: 'player', uiMode: 'classic', modular: true }, async () => {
      await waitFor(() => expect(document.querySelector('.modular-shell')).not.toBeNull());
      await waitFor(() => expect(document.querySelector('.battlemap-scroll')).not.toBeNull());
    });
    // the embedded map is just the SVG grid (no toolbar), so the HP bars are the visible DM detail
    // Only PC tokens get an HP bar in Player View; the encounter has a PC and a monster.
    const tokens = container.querySelectorAll('.battlemap-scroll svg g[opacity]');
    const hpBars = container.querySelectorAll('.battlemap-scroll svg rect[height="4"][fill="#0d1117"]');
    expect(tokens.length).toBeGreaterThan(1);
    expect(hpBars.length).toBeLessThan(tokens.length);
  });

  it('Player x Unified Command combat panel has no encounter management controls', async () => {
    await renderApp({ role: 'player', uiMode: 'unified' }, async () => {
      await screen.findByLabelText('Unified workspace navigation');
    });
    const panel = screen.getByLabelText('Encounter and Linked Summons');
    for (const name of ['+ New', 'Dup', 'Del', 'Reset', 'Start! (Roll Init)', 'Roll All Init', '+ Party', '+ Add Creature', 'Builder / Forge', '+ Timer', 'Next Turn']) {
      expect(within(panel).queryByRole('button', { name }), name).toBeNull();
    }
    expect(within(panel).queryByLabelText('Active encounter')).toBeNull();
    expect(within(panel).queryByText(/Quick Demo/)).toBeNull();
  });

  it('the sheet condition picker starts on a placeholder, not on a real condition', async () => {
    await renderApp({ role: 'player', uiMode: 'unified' }, async () => {
      await screen.findByLabelText('Unified workspace navigation');
    });
    const select = screen.getByLabelText('Condition to toggle') as HTMLSelectElement;
    expect(select.value).toBe('');
    expect(select.options[0]?.textContent).toBe('Add condition…');
    expect(screen.getByRole('button', { name: 'Toggle Cond' }).hasAttribute('disabled')).toBe(true);
  });

  it('the combat drawer per-combatant condition picker also starts on a placeholder', async () => {
    await renderApp({ role: 'player', uiMode: 'classic' }, async () => {
      await screen.findByText('Combat Rail ON');
    });
    const select = screen.getByLabelText(/ condition$/) as HTMLSelectElement;
    expect(select.value).toBe('');
    expect(select.options[0]?.textContent).toBe('Add condition…');
    expect(screen.getByRole('button', { name: '+Cond' }).hasAttribute('disabled')).toBe(true);
  });

  it('DM Studio side-nav buttons have names and mark the current section', async () => {
    await renderApp({ role: 'dm' }, async () => {
      await screen.findByLabelText('DM Studio navigation');
    });
    const nav = screen.getByLabelText('DM Studio navigation');
    const current = within(nav).getByRole('button', { name: 'Party & Sync' });
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('button', { name: 'Campaign Binder' }).hasAttribute('aria-current')).toBe(false);
  });

  it('DM header: one campaign picker, no duplicate buttons, More menu holds Settings', async () => {
    await renderApp({ role: 'dm' }, async () => {
      await screen.findByLabelText('DM Studio navigation');
    });
    const header = screen.getByRole('banner');
    expect(within(header).getAllByLabelText('Active campaign')).toHaveLength(1);
    expect(screen.getAllByLabelText('Active campaign')).toHaveLength(1);
    expect(within(header).queryByRole('button', { name: 'DM Hub' })).toBeNull();
    expect(within(header).queryByRole('button', { name: 'Battlemap' })).toBeNull();
    const names = within(header).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '');
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    // the campaign bar lives only on the Campaign Binder tab, and has no picker of its own
    expect(screen.queryByRole('button', { name: 'Export .md' })).toBeNull();
    fireEvent.click(within(screen.getByLabelText('DM Studio navigation')).getByRole('button', { name: 'Campaign Binder' }));
    await screen.findByRole('button', { name: 'Export .md' });
    expect(screen.getAllByLabelText('Active campaign')).toHaveLength(1);

    const more = within(header).getByRole('button', { name: /More/ });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(within(header).getByRole('menuitem', { name: 'Settings' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(within(header).queryByRole('menuitem', { name: 'Settings' })).toBeNull();
    // outside click closes it too
    fireEvent.click(more);
    fireEvent.pointerDown(document.body);
    expect(more.getAttribute('aria-expanded')).toBe('false');
  });

  it('Player header keeps Battlemap inside the More menu', async () => {
    await renderApp({ role: 'player', uiMode: 'classic' }, async () => {
      await screen.findByText('Combat Rail ON');
    });
    const header = screen.getByRole('banner');
    expect(within(header).queryByRole('button', { name: 'Battlemap' })).toBeNull();
    fireEvent.click(within(header).getByRole('button', { name: /More/ }));
    expect(within(header).getByRole('menuitem', { name: 'Battlemap' })).toBeTruthy();
    expect(within(header).getByRole('menuitem', { name: 'Themes' })).toBeTruthy();
  });

  it('DM role: layout controls are locked or hidden, not silently inert', async () => {
    // jsdom has no <dialog>.showModal(); fake just enough for ModalDialog to open
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
    await renderApp({ role: 'dm', modular: true }, async () => {
      await screen.findByLabelText('DM Studio navigation');
    });
    expect(screen.queryByRole('button', { name: 'Edit Blocks' })).toBeNull();
    const header = screen.getByRole('banner');
    fireEvent.click(within(header).getByRole('button', { name: /More/ }));
    fireEvent.click(within(header).getByRole('menuitem', { name: 'Settings' }));
    // a role query over the whole app tree is very slow in jsdom (it took ~46 s); wait for the open <dialog> directly
    const dialog = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('dialog[open]');
      if (!el) throw new Error('settings dialog not open yet');
      return el;
    });
    expect(within(dialog).getByText(/Applies to Player view/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: /Unified Command Studio/ }).hasAttribute('disabled')).toBe(false);
  });
});
