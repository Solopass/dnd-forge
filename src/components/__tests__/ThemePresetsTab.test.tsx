// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BUILTIN_LAYOUT_PRESETS } from '../../engine/layout-engine';
import { ThemePresetsTab } from '../theme-studio/ThemePresetsTab';

afterEach(cleanup);

describe('ThemePresetsTab', () => {
  it('filters curated setups and layouts by complexity tier', () => {
    const onApplyLayout = vi.fn();
    const onApplyTheme = vi.fn();
    const onCloseAndEditLayout = vi.fn();
    const onFlashNotice = vi.fn();

    render(
      <ThemePresetsTab
        activeLayout={BUILTIN_LAYOUT_PRESETS[0]!}
        allLayoutPresets={BUILTIN_LAYOUT_PRESETS}
        onApplyLayout={onApplyLayout}
        onApplyTheme={onApplyTheme}
        onCloseAndEditLayout={onCloseAndEditLayout}
        onFlashNotice={onFlashNotice}
      />
    );

    expect(screen.getByText('D&D Beyond Classic')).toBeTruthy();
    expect(screen.getByText('First-Time Player')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Simple' }));
    expect(screen.getByText('First-Time Player')).toBeTruthy();
    expect(screen.queryByText('D&D Beyond Classic')).toBeNull();
    expect(screen.getByText('Starter Sheet')).toBeTruthy();
  });

  it('applies full setup (theme + UI feel + layout) in one click', () => {
    const onApplyLayout = vi.fn();
    const onApplyTheme = vi.fn();
    const onCloseAndEditLayout = vi.fn();
    const onFlashNotice = vi.fn();

    render(
      <ThemePresetsTab
        activeLayout={BUILTIN_LAYOUT_PRESETS[0]!}
        allLayoutPresets={BUILTIN_LAYOUT_PRESETS}
        onApplyLayout={onApplyLayout}
        onApplyTheme={onApplyTheme}
        onCloseAndEditLayout={onCloseAndEditLayout}
        onFlashNotice={onFlashNotice}
      />
    );

    const applyButtons = screen.getAllByRole('button', { name: 'Apply Full Setup' });
    fireEvent.click(applyButtons[0]!);

    expect(onApplyTheme).toHaveBeenCalledTimes(1);
    expect(onApplyTheme.mock.calls[0]![0].id).toBe('beyond-classic');
    expect(onApplyLayout).toHaveBeenCalledTimes(1);
    expect(onApplyLayout.mock.calls[0]![0].id).toBe('layout-beyond-classic-grid');
    expect(onFlashNotice).toHaveBeenCalledWith('Applied "D&D Beyond Classic" setup!');
  });
});
