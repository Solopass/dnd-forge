// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ToastStack } from '../ToastStack';

afterEach(cleanup);

describe('ToastStack Undo button', () => {
  it('shows Undo only on a toast whose undo step is still the newest', () => {
    const onUndo = vi.fn();
    const onDismiss = vi.fn();
    render(
      <ToastStack
        suppressToasts={false}
        onDismiss={onDismiss}
        undoToken={7}
        onUndo={onUndo}
        toasts={[
          { id: 'a', text: 'Removed Longsword.', tone: 'info', undoToken: 7 },
          { id: 'b', text: 'Removed Shield.', tone: 'info', undoToken: 6 },
          { id: 'c', text: 'Attack: 17', tone: 'roll' },
        ]}
      />
    );
    const buttons = screen.getAllByRole('button', { name: 'Undo' });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]!);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith('a');
  });

  it('shows no Undo once the history has moved on', () => {
    render(
      <ToastStack
        suppressToasts={false}
        onDismiss={() => {}}
        undoToken={8}
        onUndo={() => {}}
        toasts={[{ id: 'a', text: 'Removed Longsword.', tone: 'info', undoToken: 7 }]}
      />
    );
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.getAllByText('Removed Longsword.').length).toBeGreaterThan(0);
  });

  it('renders custom action button, invokes onClick, and dismisses the toast', () => {
    const onAction = vi.fn();
    const onDismiss = vi.fn();
    render(
      <ToastStack
        suppressToasts={false}
        onDismiss={onDismiss}
        toasts={[
          {
            id: 'comp-1',
            text: 'Revivify consumes 1 Diamond (300 gp).',
            tone: 'warn',
            action: { label: 'Consume 1', onClick: onAction },
          },
        ]}
      />
    );
    const btn = screen.getByRole('button', { name: 'Consume 1' });
    fireEvent.click(btn);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith('comp-1');
  });
});
