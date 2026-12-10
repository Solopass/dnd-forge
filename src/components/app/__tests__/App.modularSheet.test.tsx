// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ACTIVE_LAYOUT_STORAGE_KEY, BUILTIN_LAYOUT_PRESETS, WIDGET_LABELS } from '../../../engine/layout-engine';
import { renderApp } from './appRenderHarness';

function widgetFrame(label: string): HTMLElement {
  const frame = Array.from(document.querySelectorAll<HTMLElement>('.widget-frame')).find(
    (el) => el.querySelector('.widget-drag-handle span:last-child')?.textContent === label.toUpperCase()
  );
  if (!frame) throw new Error(`no Modular widget "${label}"`);
  return frame;
}

const rowFor = (els: HTMLElement[]): HTMLElement => {
  const el = els.find((e) => e.closest('.forge-list-row'));
  if (!el) throw new Error('no skill row');
  return el.closest('.forge-list-row') as HTMLElement;
};

function showAllWidgets() {
  const preset = structuredClone(BUILTIN_LAYOUT_PRESETS[0]!);
  for (const w of preset.widgets) w.visible = true;
  localStorage.setItem(ACTIVE_LAYOUT_STORAGE_KEY, JSON.stringify(preset));
}

const latestCard = () => {
  const el = document.querySelector('.game-log-card');
  return {
    label: el?.querySelector('.game-log-card__label')?.textContent ?? null,
    total: el?.querySelector('.game-log-card__total')?.textContent ?? null,
    hasD20: Boolean(el?.querySelector('.game-log-card__dice')),
  };
};

describe('Modular Grid uses the shared sheet blocks', () => {
  it('a skill check from the Modular skills widget makes the same roll card as Classic', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    showAllWidgets();
    await renderApp({ role: 'player', uiMode: 'classic', modular: true }, async () => {
      await waitFor(() => expect(document.querySelector('.modular-shell')).not.toBeNull());
    });
    const skills = widgetFrame(WIDGET_LABELS.skills);
    fireEvent.click(within(skills).getByRole('button', { name: 'List' }));
    const stealthRow = rowFor(within(skills).getAllByText(/Stealth/));
    fireEvent.click(within(stealthRow).getByRole('button'));
    await waitFor(() => expect(latestCard().label).toBe('Stealth'));
    const modularCard = latestCard();
    expect(modularCard.hasD20).toBe(true);
    cleanup();
    localStorage.clear();

    await renderApp({ role: 'player', uiMode: 'classic', modular: false }, async () => {
      await screen.findByLabelText('Character Vitals');
    });
    const classicRow = rowFor(await screen.findAllByText(/Stealth/));
    fireEvent.click(within(classicRow).getByRole('button'));
    await waitFor(() => expect(latestCard().label).toBe('Stealth'));
    expect(latestCard()).toEqual(modularCard);
    vi.restoreAllMocks();
  });

  it('a saving throw from the Modular abilities widget rolls a d20 card; the vitals widget shows death saves at 0 HP', async () => {
    showAllWidgets();
    await renderApp({ role: 'player', uiMode: 'classic', modular: true }, async () => {
      await waitFor(() => expect(document.querySelector('.modular-shell')).not.toBeNull());
    });
    fireEvent.click(within(widgetFrame(WIDGET_LABELS.abilities)).getByLabelText(/Roll DEX saving throw/));
    await waitFor(() => expect(latestCard().label).toBe('DEX Save'));
    expect(latestCard().hasD20).toBe(true);

    const vitals = widgetFrame(WIDGET_LABELS.vitals);
    expect(within(vitals).queryByText('DEATH SAVING THROWS')).toBeNull();
    fireEvent.change(within(vitals).getByLabelText('Exact damage or healing amount'), { target: { value: '999' } });
    fireEvent.click(within(vitals).getByRole('button', { name: 'Dmg' }));
    await within(vitals).findByText('DEATH SAVING THROWS');
    expect(within(vitals).getByRole('button', { name: 'Roll Death Save' })).toBeTruthy();
    // rests and resource pools sit in the same widget now
    expect(within(vitals).getByRole('button', { name: 'Short Rest' })).toBeTruthy();
    expect(within(vitals).getByRole('button', { name: '+ Pool' })).toBeTruthy();
  });
});
