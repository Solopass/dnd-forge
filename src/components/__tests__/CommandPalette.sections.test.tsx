// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { CommandPalette } from '../SummonCombatDrawer';
import type { ContentFixApi } from '../ContentFixesReview';
import type { CompendiumEntity } from '../../types/compendium';
import { installDialogPolyfill } from './dialogPolyfill';

installDialogPolyfill();

const noop = async () => {};
function spell(id: string, name: string, text: string): CompendiumEntity {
  return {
    id,
    name,
    source: 'SRD 5.1',
    ruleset: '2014',
    category: 'spell',
    spellLevel: 3,
    castingTime: '1 action',
    range: '150 feet',
    duration: 'Instantaneous',
    entries: [text],
    activities: [],
  } as unknown as CompendiumEntity;
}
const FIREBALL = spell('s-fireball', 'Fireball', 'A bright streak flashes and blossoms into an explosion of flame.');
const FLY = spell('s-fly', 'Fly', 'You touch a creature and it gains a flying speed of 60 feet.');

function palette(extra: Partial<React.ComponentProps<typeof CommandPalette>> = {}) {
  return (
    <CommandPalette
      isOpen
      onClose={() => {}}
      searchCompendium={() => [FIREBALL, FLY]}
      onAddCompendiumItem={() => {}}
      onInstallContentPack={noop}
      onImportDdbPdf={noop}
      onImportHomebrew={noop}
      onImportJsonText={noop}
      {...extra}
    />
  );
}

describe('Compendium section', () => {
  afterEach(cleanup);

  it('shows the selected entry text next to the list, with + Sheet there', () => {
    const add = vi.fn();
    render(palette({ onAddCompendiumItem: add }));
    const detail = document.querySelector('[data-compendium-detail]') as HTMLElement;
    // the first result is selected on open
    expect(within(detail).getByText(/explosion of flame/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Fly/ }));
    expect(within(detail).getByText(/flying speed of 60 feet/)).toBeTruthy();
    fireEvent.click(within(detail).getByRole('button', { name: '+ Sheet' }));
    expect(add).toHaveBeenCalledWith(FLY);
  });

  it('moves the selection with the arrow keys from the search box', () => {
    render(palette());
    const detail = document.querySelector('[data-compendium-detail]') as HTMLElement;
    fireEvent.keyDown(screen.getByLabelText('Search compendium'), { key: 'ArrowDown' });
    expect(within(detail).getByText(/flying speed of 60 feet/)).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText('Search compendium'), { key: 'ArrowUp' });
    expect(within(detail).getByText(/explosion of flame/)).toBeTruthy();
  });

  it('has no import tabs, and links to Content & packs', () => {
    render(palette());
    expect(screen.queryByRole('button', { name: 'Paste Markdown' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Content & packs/ }));
    expect(screen.getByRole('button', { name: 'SRD & DLC Packs' })).toBeTruthy();
    expect(screen.queryByLabelText('Search compendium')).toBeNull();
  });
});

describe('Content & packs section', () => {
  afterEach(cleanup);

  it('opens on the packs tab with one Import tab holding the three formats', () => {
    render(palette({ section: 'content' }));
    expect(screen.queryByLabelText('Search compendium')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    const group = screen.getByRole('group', { name: 'Import format' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'D&D Beyond PDF',
      'Paste Markdown',
      '5e.tools / Backup JSON',
    ]);
    fireEvent.click(within(group).getByRole('button', { name: 'Paste Markdown' }));
    expect(screen.getByRole('button', { name: /Parse & Add/ })).toBeTruthy();
  });

  it('opens straight on a named tab', () => {
    render(palette({ section: 'content', initialContentTab: 'json' }));
    expect(screen.getByRole('group', { name: 'Import format' })).toBeTruthy();
  });

  it('a fix request (from the item inspector) opens Content & packs with the fix editor', () => {
    const api = {
      role: 'player',
      fixes: [],
      entities: [FIREBALL],
      getEffective: (id: string) => (id === FIREBALL.id ? FIREBALL : undefined),
      propose: async () => ({ ok: true }),
    } as unknown as ContentFixApi;
    render(palette({ initialFixEntityId: FIREBALL.id, fixApi: api }));
    expect(screen.queryByLabelText('Search compendium')).toBeNull();
    expect(screen.getByRole('button', { name: /^Fixes/ }).className).toContain('active');
    expect(screen.getByDisplayValue('Fireball')).toBeTruthy();
  });
});
