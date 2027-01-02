// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ImprovTab } from '../ImprovTab';
import { LOCAL_AI_CODM_STORAGE_KEY } from '../../../engine/local-ai-codm';
import type { CampaignEntry } from '../../../types/campaign';

const sampleEntries: CampaignEntry[] = [
  {
    id: 'e-1',
    category: 'location',
    title: 'Stonehill Inn',
    summary: 'Warm Phandalin tavern',
    body: 'Central meeting place.',
    tags: [],
    status: 'active',
    updatedAt: '2027-01-01T00:00:00Z',
  },
];

describe('ImprovTab Local AI Co-DM', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('auto-links Binder titles, lets the DM pick Save-As category, and clears loading cleanly on Cancel', async () => {
    localStorage.setItem(
      LOCAL_AI_CODM_STORAGE_KEY,
      JSON.stringify({ enabled: true, baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3.2' })
    );

    const onUpsertEntry = vi.fn();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: 'llama3.2',
            choices: [{ message: { content: 'Meet the courier at Stonehill Inn before dawn.' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    render(
      <ImprovTab
        characterList={[]}
        campaignName="Phandelver"
        binderEntries={sampleEntries}
        onUpsertEntry={onUpsertEntry}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Draft with Local AI' }));
    await waitFor(() => {
      expect(screen.getByText(/Auto-linked: Stonehill Inn/i)).toBeTruthy();
    });
    expect(screen.getByText(/Meet the courier at @\[Stonehill Inn\]/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Save draft category'), { target: { value: 'quest' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Draft to Binder' }));
    expect(onUpsertEntry).toHaveBeenCalledTimes(1);
    expect(onUpsertEntry.mock.calls[0]?.[0].category).toBe('quest');

    // Verify clicking Cancel clears loading state without flashing an error alert.
    fetchSpy.mockImplementationOnce(
      () => new Promise<Response>(() => {
        // intentionally pending
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Draft with Local AI' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Draft with Local AI' })).toBeTruthy();
  });
});
