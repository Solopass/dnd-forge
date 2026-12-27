// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MacroBar } from '../MacroBar';

afterEach(() => cleanup());

describe('MacroBar', () => {
  it('keeps existing dice macros working with one click', () => {
    const onRoll = vi.fn();
    render(
      <MacroBar
        macros={[{ id: 'm1', label: 'Sneak', expr: '3d6' }]}
        onRoll={onRoll}
        onAdd={() => ({ ok: true })}
        onRemove={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Sneak/ }));
    expect(onRoll).toHaveBeenCalledWith('Sneak', '3d6');
  });

  it('validates, runs, and saves script macros from the Run Script panel', async () => {
    const onRunScript = vi.fn(async () => ({
      ok: true,
      executed: 2,
      log: [
        { index: 0, type: 'hold_breath' as const, ok: true, message: 'Holding breath (pc-1)' },
        { index: 1, type: 'dodge' as const, ok: true, message: 'Dodge (pc-1)' },
      ],
    }));
    const onAddScript = vi.fn(() => ({ ok: true as const }));

    render(
      <MacroBar
        macros={[]}
        onRoll={vi.fn()}
        onAdd={() => ({ ok: true })}
        onRemove={vi.fn()}
        onRunScript={onRunScript}
        onAddScript={onAddScript}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Run Script' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hold breath & Dodge' }));
    fireEvent.click(screen.getByRole('button', { name: 'Validate' }));
    expect(screen.getByRole('status').textContent).toContain('Valid: 3 commands.');

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(onRunScript).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Save as Macro' }));
    expect(onAddScript).toHaveBeenCalledWith('Hold breath & Dodge', expect.stringContaining('hold_breath self'));
  });
});
