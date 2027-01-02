// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BinderTab } from '../BinderTab';
import { LOCAL_AI_CODM_STORAGE_KEY } from '../../../engine/local-ai-codm';
import type { CampaignRecord } from '../../../types/campaign';

const sampleCampaign: CampaignRecord = {
  id: 'camp-1',
  name: 'Test Campaign',
  setting: 'Forgotten Realms',
  clock: {
    day: 1,
    hour: 9,
    minute: 0,
    calendarName: 'Harptos',
    weather: 'Clear',
    activeTimers: [],
  },
  partyXpTotal: 0,
  partyLootGp: 0,
  partyLootItems: [],
  packs: [],
  createdAt: '2026-12-29T00:00:00Z',
  entries: [
    {
      id: 'e-1',
      category: 'npc',
      title: 'Elara',
      summary: 'Town archivist',
      body: 'Knows about @[Sunken Keep] and @Vex.',
      tags: [],
      status: 'active',
      pinned: true,
      updatedAt: '2026-12-29T00:00:00Z',
    },
    {
      id: 'e-2',
      category: 'location',
      title: 'Sunken Keep',
      summary: 'Flooded fortress',
      body: 'Guarded by undead.',
      tags: [],
      status: 'active',
      pinned: false,
      updatedAt: '2026-12-29T00:00:00Z',
    },
    {
      id: 'e-3',
      category: 'npc',
      title: 'Vex',
      summary: 'Scout',
      body: 'Watches the road.',
      tags: [],
      status: 'active',
      pinned: false,
      updatedAt: '2026-12-29T00:00:00Z',
    },
  ],
};

describe('BinderTab keyboard @Entity autocomplete and inline links', () => {
  afterEach(cleanup);

  it('renders inline clickable wiki/entity link chips inside entry bodies', () => {
    render(
      <BinderTab
        campaign={sampleCampaign}
        onUpsertEntry={vi.fn()}
        onDeleteEntry={vi.fn()}
      />
    );
    const keepButtons = screen.getAllByRole('button', { name: 'Sunken Keep' });
    expect(keepButtons.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(keepButtons[0]!);
    expect((screen.getByLabelText('Search campaign binder') as HTMLInputElement).value).toBe('Sunken Keep');
  });

  it('supports ArrowDown, ArrowUp wrap, Enter, Tab, and Escape on @ mention autocomplete', () => {
    render(
      <BinderTab
        campaign={sampleCampaign}
        onUpsertEntry={vi.fn()}
        onDeleteEntry={vi.fn()}
      />
    );
    const textarea = screen.getByPlaceholderText(/Motivations, clues/i) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Meet @', selectionStart: 6 } });

    const listbox = screen.getByRole('listbox', { name: 'Entity mention suggestions' });
    const getMentionOptions = () => Array.from(listbox.querySelectorAll('[role="option"]'));
    expect(getMentionOptions().length).toBe(3);
    expect(getMentionOptions()[0]?.getAttribute('aria-selected')).toBe('true');

    // ArrowUp wraps to the last item (Vex).
    fireEvent.keyDown(textarea, { key: 'ArrowUp' });
    expect(getMentionOptions()[2]?.getAttribute('aria-selected')).toBe('true');

    // Escape closes the listbox.
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(screen.queryByRole('listbox', { name: 'Entity mention suggestions' })).toBeNull();

    // Reopen (change value so React fires onChange) and pick with ArrowDown + Enter.
    fireEvent.change(textarea, { target: { value: '', selectionStart: 0 } });
    fireEvent.change(textarea, { target: { value: 'Meet @', selectionStart: 6 } });
    fireEvent.keyDown(textarea, { key: 'ArrowDown' });
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(textarea.value).toBe('Meet @[Sunken Keep] ');

    // Reopen and pick with Tab.
    fireEvent.change(textarea, { target: { value: 'Ask @V', selectionStart: 6 } });
    fireEvent.keyDown(textarea, { key: 'Tab' });
    expect(textarea.value).toBe('Ask @Vex ');
  });

  it('clears open mention suggestions on Cancel Edit', () => {
    render(
      <BinderTab
        campaign={sampleCampaign}
        onUpsertEntry={vi.fn()}
        onDeleteEntry={vi.fn()}
      />
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
    const textarea = screen.getByPlaceholderText(/Motivations, clues/i) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Check @', selectionStart: 7 } });
    expect(screen.getByRole('listbox', { name: 'Entity mention suggestions' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel Edit' }));
    expect(screen.queryByRole('listbox', { name: 'Entity mention suggestions' })).toBeNull();
    expect(textarea.value).toBe('');
  });

  it('ranks prefix mention matches ahead of word-start and substring matches', () => {
    const campaignWithVault: CampaignRecord = {
      ...sampleCampaign,
      entries: [
        {
          id: 'e-vault',
          category: 'location',
          title: 'Sunken Vault of Thornwatch',
          summary: 'Flooded keep',
          body: '',
          tags: [],
          status: 'active',
          pinned: false,
          updatedAt: '2026-12-29T00:00:00Z',
        },
        {
          id: 'e-val',
          category: 'location',
          title: 'Old Vale',
          summary: 'Quiet valley',
          body: '',
          tags: [],
          status: 'active',
          pinned: false,
          updatedAt: '2026-12-29T00:00:00Z',
        },
        {
          id: 'e-silver',
          category: 'location',
          title: 'Silverson Hall',
          summary: 'Guild hall',
          body: '',
          tags: [],
          status: 'active',
          pinned: false,
          updatedAt: '2026-12-29T00:00:00Z',
        },
        ...sampleCampaign.entries,
      ],
    };
    render(
      <BinderTab
        campaign={campaignWithVault}
        onUpsertEntry={vi.fn()}
        onDeleteEntry={vi.fn()}
      />
    );
    const textarea = screen.getByPlaceholderText(/Motivations, clues/i) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Visit @v', selectionStart: 8 } });
    const options = Array.from(
      screen.getByRole('listbox', { name: 'Entity mention suggestions' }).querySelectorAll('[role="option"]')
    ).map((el) => el.textContent);
    expect(options[0]).toBe('@Vex');
    expect(options.slice(1, 3)).toEqual(['@Sunken Vault of Thornwatch', '@Old Vale']);
    expect(options[3]).toBe('@Silverson Hall');
  });

  it('ranks punctuation-delimited word-start matches ahead of mid-word substrings', () => {
    const campaignWithPunct: CampaignRecord = {
      ...sampleCampaign,
      entries: [
        {
          id: 'e-mid',
          category: 'location',
          title: 'Silverson Hall',
          summary: 'Guild hall',
          body: '',
          tags: [],
          status: 'active',
          pinned: false,
          updatedAt: '2026-12-29T00:00:00Z',
        },
        {
          id: 'e-hyphen',
          category: 'npc',
          title: 'Iron-Vane',
          summary: 'Mercenary captain',
          body: '',
          tags: [],
          status: 'active',
          pinned: false,
          updatedAt: '2026-12-29T00:00:00Z',
        },
        {
          id: 'e-paren',
          category: 'location',
          title: 'Tower (Vault)',
          summary: 'Sealed lower floor',
          body: '',
          tags: [],
          status: 'active',
          pinned: false,
          updatedAt: '2026-12-29T00:00:00Z',
        },
      ],
    };
    render(
      <BinderTab
        campaign={campaignWithPunct}
        onUpsertEntry={vi.fn()}
        onDeleteEntry={vi.fn()}
      />
    );
    const textarea = screen.getByPlaceholderText(/Motivations, clues/i) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Check @v', selectionStart: 8 } });
    const options = Array.from(
      screen.getByRole('listbox', { name: 'Entity mention suggestions' }).querySelectorAll('[role="option"]')
    ).map((el) => el.textContent);
    expect(options).toEqual(['@Iron-Vane', '@Tower (Vault)', '@Silverson Hall']);
  });

  it('applies initialSearch once, resets category filter, and calls onConsumeInitialSearch', () => {
    const onConsumeInitialSearch = vi.fn();
    render(
      <BinderTab
        campaign={sampleCampaign}
        initialSearch={{ query: 'Vex', nonce: 1 }}
        onConsumeInitialSearch={onConsumeInitialSearch}
        onUpsertEntry={vi.fn()}
        onDeleteEntry={vi.fn()}
      />
    );

    expect((screen.getByLabelText('Search campaign binder') as HTMLInputElement).value).toBe('Vex');
    expect(onConsumeInitialSearch).toHaveBeenCalledTimes(1);
  });

  it('shows linked shops and map pins on Binder entry cards and jumps to shops', () => {
    const onJumpToShop = vi.fn();
    const linkedCampaign: CampaignRecord = {
      ...sampleCampaign,
      shops: [
        {
          id: 'shop-keep',
          name: 'Keep Quartermaster',
          locationEntryId: 'e-2',
          priceModPct: 0,
          items: [],
        },
      ],
      worldMapPins: [
        {
          id: 'pin-keep',
          xPct: 50,
          yPct: 50,
          label: 'Sunken Keep Pin',
          kind: 'location',
          entryId: 'e-2',
        },
      ],
    };

    render(
      <BinderTab
        campaign={linkedCampaign}
        onJumpToShop={onJumpToShop}
        onUpsertEntry={vi.fn()}
        onDeleteEntry={vi.fn()}
      />
    );

    expect(screen.getByText('Sunken Keep Pin')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep Quartermaster' }));
    expect(onJumpToShop).toHaveBeenCalledWith('shop-keep');
  });

  it('shows Open Map Scene on linked location entries and invokes onOpenScene', () => {
    const onOpenScene = vi.fn();
    const withScene: CampaignRecord = {
      ...sampleCampaign,
      entries: sampleCampaign.entries.map((e) =>
        e.id === 'e-2' ? { ...e, sceneId: 'scene-keep' } : e
      ),
    };

    render(
      <BinderTab
        campaign={withScene}
        scenes={[{ id: 'scene-keep', name: 'Sunken Keep Courtyard' }]}
        onOpenScene={onOpenScene}
        onUpsertEntry={vi.fn()}
        onDeleteEntry={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open Map Scene' }));
    expect(onOpenScene).toHaveBeenCalledWith('scene-keep');
  });

  it('shows a non-clickable badge when a linked map scene has been deleted', () => {
    const orphaned: CampaignRecord = {
      ...sampleCampaign,
      entries: sampleCampaign.entries.map((e) =>
        e.id === 'e-2' ? { ...e, sceneId: 'deleted-scene' } : e
      ),
    };

    render(
      <BinderTab
        campaign={orphaned}
        scenes={[{ id: 'scene-keep', name: 'Sunken Keep Courtyard' }]}
        onOpenScene={vi.fn()}
        onUpsertEntry={vi.fn()}
        onDeleteEntry={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: 'Open Map Scene' })).toBeNull();
    expect(screen.getByText('Map scene missing')).toBeTruthy();
  });

  it('hides Local AI Co-DM draft button when disabled and appends draft when enabled', async () => {
    localStorage.removeItem(LOCAL_AI_CODM_STORAGE_KEY);
    const { unmount } = render(
      <BinderTab
        campaign={sampleCampaign}
        onUpsertEntry={vi.fn()}
        onDeleteEntry={vi.fn()}
      />
    );
    expect(screen.queryByRole('button', { name: 'Draft Notes (Local AI)' })).toBeNull();
    unmount();

    localStorage.setItem(
      LOCAL_AI_CODM_STORAGE_KEY,
      JSON.stringify({ enabled: true, baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3.2' })
    );
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: 'llama3.2',
          choices: [{ message: { content: 'She guards the ledger behind a loose stone.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    try {
      render(
        <BinderTab
          campaign={sampleCampaign}
          onUpsertEntry={vi.fn()}
          onDeleteEntry={vi.fn()}
        />
      );
      fireEvent.change(screen.getByLabelText('TITLE'), { target: { value: 'Sister Maren' } });
      fireEvent.click(screen.getByRole('button', { name: 'Draft Notes (Local AI)' }));

      const textarea = screen.getByPlaceholderText(/Motivations, clues/i) as HTMLTextAreaElement;
      await waitFor(() => {
        expect(textarea.value).toContain('She guards the ledger behind a loose stone.');
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
      localStorage.removeItem(LOCAL_AI_CODM_STORAGE_KEY);
    }
  });
});
