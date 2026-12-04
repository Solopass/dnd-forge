// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StatusConsole } from '../SummonCombatDrawer';

const players = [
  { seatId: 'pl-ann', name: 'Ann' },
  { seatId: 'pl-bob', name: 'Bob' },
];

function mount(role: 'idle' | 'host' | 'player', extra: Partial<Parameters<typeof StatusConsole>[0]> = {}) {
  const onSendChat = vi.fn(() => true);
  const onSendWhisperToPlayer = vi.fn(() => true);
  const view = render(
    <StatusConsole
      lines={[]}
      consoleSize="normal"
      onCycleConsoleSize={() => {}}
      onClearLog={() => {}}
      onRollExpression={() => {}}
      role={role}
      filter="all"
      onFilterChange={() => {}}
      onSendChat={onSendChat}
      onSendWhisper={() => true}
      players={players}
      onSendWhisperToPlayer={onSendWhisperToPlayer}
      dmRollsHidden={false}
      onToggleDmRolls={() => {}}
      canLoadOlder={false}
      onLoadOlder={async () => {}}
      {...extra}
    />
  );
  return { onSendChat, onSendWhisperToPlayer, view };
}

describe('status console: DM whisper', () => {
  afterEach(cleanup);

  it('shows the Send to select for the host only', () => {
    mount('host');
    expect(screen.getByRole('combobox', { name: 'Send to' })).toBeTruthy();
    cleanup();
    mount('player');
    expect(screen.queryByRole('combobox', { name: 'Send to' })).toBeNull();
    cleanup();
    mount('idle');
    expect(screen.queryByRole('combobox', { name: 'Send to' })).toBeNull();
  });

  it('whispers to the picked player and says chat for Everyone', () => {
    const { onSendChat, onSendWhisperToPlayer } = mount('host');
    const select = screen.getByRole('combobox', { name: 'Send to' }) as HTMLSelectElement;
    expect([...select.options].map((o) => o.text)).toEqual(['Everyone', 'Ann', 'Bob']);
    const input = screen.getByRole('textbox', { name: 'Chat message' });
    fireEvent.change(input, { target: { value: 'hello all' } });
    fireEvent.submit(input.closest('form')!);
    expect(onSendChat).toHaveBeenCalledWith('hello all');

    fireEvent.change(select, { target: { value: 'pl-bob' } });
    const whisper = screen.getByPlaceholderText('Whisper to Bob...');
    fireEvent.change(whisper, { target: { value: 'a trap' } });
    fireEvent.submit(whisper.closest('form')!);
    expect(onSendWhisperToPlayer).toHaveBeenCalledWith('pl-bob', 'a trap');
    expect(onSendChat).toHaveBeenCalledTimes(1);
  });

  it('falls back to Everyone when the picked seat leaves', () => {
    const { view } = mount('host');
    fireEvent.change(screen.getByRole('combobox', { name: 'Send to' }), { target: { value: 'pl-bob' } });
    expect(screen.getByPlaceholderText('Whisper to Bob...')).toBeTruthy();
    view.rerender(
      <StatusConsole
        lines={[]}
        consoleSize="normal"
        onCycleConsoleSize={() => {}}
        onClearLog={() => {}}
        onRollExpression={() => {}}
        role="host"
        filter="all"
        onFilterChange={() => {}}
        onSendChat={() => true}
        onSendWhisper={() => true}
        players={[players[0]!]}
        onSendWhisperToPlayer={() => true}
        dmRollsHidden={false}
        onToggleDmRolls={() => {}}
        canLoadOlder={false}
        onLoadOlder={async () => {}}
      />
    );
    expect((screen.getByRole('combobox', { name: 'Send to' }) as HTMLSelectElement).value).toBe('');
    expect(screen.getByPlaceholderText('Say something to the table...')).toBeTruthy();
  });
});
