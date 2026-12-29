// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WelcomeDialog } from '../WelcomeDialog';
import { installDialogPolyfill } from './dialogPolyfill';

installDialogPolyfill();

describe('WelcomeDialog', () => {
  afterEach(cleanup);

  it('a player picks a layout in a second step; Beyond Classic is the recommended one', () => {
    const onChoose = vi.fn();
    render(<WelcomeDialog isOpen onClose={() => {}} onChoose={onChoose} />);
    fireEvent.click(screen.getByRole('button', { name: /playing a character/ }));
    expect(screen.getByRole('button', { name: /Beyond Classic.*recommended/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Modular Grid/ }));
    expect(onChoose).toHaveBeenCalledWith('player', 'modular');
  });

  it('the DM choice needs no layout', () => {
    const onChoose = vi.fn();
    render(<WelcomeDialog isOpen onClose={() => {}} onChoose={onChoose} />);
    fireEvent.click(screen.getByRole('button', { name: /I'm the DM/ }));
    expect(onChoose).toHaveBeenCalledWith('dm', 'classic');
  });

  it('Skip closes without choosing, and the three pointers are shown', () => {
    const onClose = vi.fn();
    const onChoose = vi.fn();
    render(<WelcomeDialog isOpen onClose={onClose} onChoose={onChoose} />);
    expect(screen.getByText(/Ctrl\+K opens the Compendium/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('keeps the role the player picked when closing or pressing Skip', () => {
    const onClose = vi.fn();
    const onSelectRole = vi.fn();
    render(<WelcomeDialog isOpen onClose={onClose} onChoose={() => {}} onSelectRole={onSelectRole} />);
    fireEvent.click(screen.getByRole('button', { name: /playing a character/ }));
    expect(onSelectRole).toHaveBeenLastCalledWith('player');
    onSelectRole.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(onSelectRole).toHaveBeenCalledWith('player');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
