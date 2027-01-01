// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DmScreenTab } from '../DmScreenTab';

describe('DmScreenTab first-time DM quick-start', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders plain-English DM quick-start steps, DC guide, and triggers a quick d20 roll', () => {
    const onRollExpression = vi.fn();
    render(<DmScreenTab onRollExpression={onRollExpression} />);

    const card = screen.getByTestId('new-dm-quickstart');
    expect(card.textContent).toContain('FIRST-TIME DM QUICK-START');
    expect(card.textContent).toContain('Easy 10');
    expect(card.textContent).toContain('Medium 15');
    expect(card.textContent).toContain('Hard 20');
    expect(card.textContent).toContain('Very Hard 25');

    fireEvent.click(screen.getByText(/FIRST-TIME DM QUICK-START/i));
    fireEvent.click(screen.getByRole('button', { name: 'Roll Quick d20' }));
    expect(onRollExpression).toHaveBeenCalledWith('DM Quick Check (d20)', '1d20');
  });

  it('triggers onBuildStarterSession and displays confirmation status', () => {
    const onBuildStarterSession = vi.fn();
    render(
      <DmScreenTab
        onRollExpression={vi.fn()}
        onBuildStarterSession={onBuildStarterSession}
      />
    );

    fireEvent.click(screen.getByText(/FIRST-TIME DM QUICK-START/i));
    fireEvent.click(screen.getByRole('button', { name: 'Build My First Session' }));
    expect(onBuildStarterSession).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).toContain('Added 1 location, 2 NPCs, and 1 quest hook');
    expect(screen.getByTestId('dm-jargon-glossary').textContent).toContain('DC (Difficulty Class)');
  });
});
