// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LayoutPresetsDialog } from '../LayoutPresetsDialog';
import { cleanPreset, encodePresetCode, type LayoutPreset } from '../../engine/layout-preset';

afterEach(cleanup);

// jsdom has no <dialog>.showModal
HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
  this.setAttribute('open', '');
};

function setup(presets: LayoutPreset[] = []) {
  const props = {
    isOpen: true,
    onClose: vi.fn(),
    presets,
    currentBase: 'classic' as const,
    onCapture: vi.fn((name: string) => cleanPreset({ id: 'lp-new', name, base: 'classic' }, { keepId: true })),
    onAdd: vi.fn(() => null),
    onRename: vi.fn(() => null),
    onRemove: vi.fn((id: string) => ({ preset: presets.find((p) => p.id === id)!, index: 0 })),
    onRestore: vi.fn(() => null),
    onUse: vi.fn(),
  };
  render(<LayoutPresetsDialog {...props} />);
  return props;
}

describe('LayoutPresetsDialog', () => {
  it('saves the layout in use under a name', () => {
    const p = setup();
    fireEvent.change(screen.getByLabelText('Preset name'), { target: { value: 'Table night' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
    expect(p.onCapture).toHaveBeenCalledWith('Table night');
    expect(p.onAdd).toHaveBeenCalledTimes(1);
  });

  it('delete offers Undo that restores the preset', () => {
    const mine = cleanPreset({ id: 'lp-1', name: 'Mine', base: 'unified' }, { keepId: true })!;
    const p = setup([mine]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    expect(p.onRemove).toHaveBeenCalledWith('lp-1');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(p.onRestore).toHaveBeenCalledWith(mine, 0);
  });

  it('import only previews; nothing is saved or used until a button is pressed', () => {
    const p = setup();
    const code = encodePresetCode(cleanPreset({ name: 'Shared', base: 'modular' })!);
    fireEvent.change(screen.getByLabelText('Layout code or file text'), { target: { value: code } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByLabelText('Import preview').textContent).toContain('Shared');
    expect(p.onAdd).not.toHaveBeenCalled();
    expect(p.onUse).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save and use' }));
    expect(p.onAdd).toHaveBeenCalledTimes(1);
    expect(p.onUse).toHaveBeenCalledTimes(1);
  });

  it('a bad code shows a message and applies nothing', () => {
    const p = setup();
    fireEvent.change(screen.getByLabelText('Layout code or file text'), { target: { value: 'SRL1:!!!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByRole('alert').textContent).toMatch(/not a layout/i);
    expect(p.onAdd).not.toHaveBeenCalled();
  });
});
