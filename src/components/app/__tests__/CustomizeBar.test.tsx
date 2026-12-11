// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CustomizeBar } from '../CustomizeBar';
import { defaultColumnLayout, visibleBlocks } from '../../../engine/column-layout';
import type { ColumnLayoutConfig } from '../../../types/column-layout';

afterEach(cleanup);

/** A tiny host with the same draft / Done / Cancel / Reset behaviour as useColumnLayout. */
function Host({ kind, onSaved }: { kind: 'classic' | 'unified'; onSaved: (c: ColumnLayoutConfig) => void }) {
  const [saved] = useState(defaultColumnLayout(kind));
  const [draft, setDraft] = useState<ColumnLayoutConfig>(saved);
  return (
    <div>
      <output data-testid="left">{visibleBlocks(kind, draft, 'left').map((b) => b.id).join(',')}</output>
      <output data-testid="right">{visibleBlocks(kind, draft, 'right').map((b) => b.id).join(',')}</output>
      <CustomizeBar
        kind={kind}
        config={draft}
        onChange={(fn) => setDraft((d) => fn(d))}
        onDone={() => onSaved(draft)}
        onCancel={() => setDraft(saved)}
        onReset={() => setDraft(defaultColumnLayout(kind))}
      />
    </div>
  );
}

describe('CustomizeBar', () => {
  it('hides a block, moves one to the right column, and Cancel brings everything back', () => {
    render(<Host kind="unified" onSaved={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide Skills' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Resources & slots to the right column' }));
    expect(screen.getByTestId('left').textContent).toBe('hp,abilities');
    expect(screen.getByTestId('right').textContent).toBe('resources');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('left').textContent).toBe('hp,abilities,resources,skills');
    expect(screen.getByTestId('right').textContent).toBe('');
  });
  it('Reset goes back to the defaults; Done hands over the draft', () => {
    let saved: ColumnLayoutConfig | null = null;
    render(<Host kind="unified" onSaved={(c) => (saved = c)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Move Skills up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Icons' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(saved).not.toBeNull();
    expect((saved as unknown as ColumnLayoutConfig).rail).toBe('icons');
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByTestId('left').textContent).toBe('hp,abilities,resources,skills');
  });
  it('the last visible block and the last visible tab cannot be hidden', () => {
    render(<Host kind="classic" onSaved={() => {}} />);
    // Classic lists three blocks (the strip carries the abilities)
    expect(screen.queryByRole('button', { name: 'Hide Abilities' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hide Skills' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hide Resources & slots' }));
    expect((screen.getByRole('button', { name: 'Hide Health, rests & conditions' }) as HTMLButtonElement).disabled).toBe(true);
    for (const t of ['Spells', 'Inventory', 'Features & Notes', 'Description', 'Companions']) {
      fireEvent.click(screen.getByRole('button', { name: `Hide ${t}` }));
    }
    expect((screen.getByRole('button', { name: 'Hide Actions' }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('Classic offers the strip choice, Unified the rail choice', () => {
    const { unmount } = render(<Host kind="classic" onSaved={() => {}} />);
    expect(screen.getByRole('group', { name: 'Top stats strip' })).toBeTruthy();
    unmount();
    render(<Host kind="unified" onSaved={() => {}} />);
    expect(screen.getByRole('group', { name: 'Left rail' })).toBeTruthy();
  });
});
