// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TurnAssistantBanner } from '../TurnAssistantBanner';

describe('TurnAssistantBanner', () => {
  afterEach(cleanup);

  it('renders 2024 standard actions and Heroic Inspiration Ready badge, toggling used state', () => {
    const onSelectAction = vi.fn();
    render(
      <TurnAssistantBanner
        enabled
        character={{
          ruleset: '2024',
          heroicInspiration: true,
          conditions: [],
          concentrationSpell: 'Bless',
        }}
        onSelectAction={onSelectAction}
      />
    );

    expect(screen.getByTestId('turn-assistant-inspiration').textContent).toBe('Heroic Inspiration Ready');
    expect(screen.getByTestId('turn-assistant-concentration').textContent).toContain('Bless');

    for (const action of ['Influence', 'Magic', 'Search', 'Study', 'Utilize']) {
      expect(screen.getByRole('button', { name: action })).toBeTruthy();
    }

    const studyBtn = screen.getByRole('button', { name: 'Study' });
    expect(studyBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(studyBtn);
    expect(studyBtn.getAttribute('aria-pressed')).toBe('true');
    expect(onSelectAction).toHaveBeenCalledWith('Study', 'action');

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(studyBtn.getAttribute('aria-pressed')).toBe('false');
  });

  it('stays hidden when disabled and falls back to default 2014 actions when character is missing', () => {
    const { container, rerender } = render(<TurnAssistantBanner enabled={false} character={null} />);
    expect(container.firstChild).toBeNull();
    rerender(<TurnAssistantBanner enabled character={null} />);
    expect(screen.getByRole('button', { name: 'Cast a Spell' })).toBeTruthy();
  });
});
