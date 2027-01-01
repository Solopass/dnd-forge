// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  DM_JARGON_GLOSSARY,
  DmJargonGlossary,
  NEW_DM_TIPS_STORAGE_KEY,
  NewDmTip,
} from '../NewDmTip';

describe('NewDmTip & DmJargonGlossary', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('renders by default, hides on click, and persists preference in localStorage', () => {
    const { rerender } = render(<NewDmTip tipKey="test">Try rolling a d20.</NewDmTip>);
    expect(screen.getByTestId('new-dm-tip-test').textContent).toContain('Try rolling a d20.');

    fireEvent.click(screen.getByRole('button', { name: 'Hide new DM tips' }));
    expect(screen.queryByTestId('new-dm-tip-test')).toBeNull();
    expect(localStorage.getItem(NEW_DM_TIPS_STORAGE_KEY)).toBe('off');

    rerender(<NewDmTip tipKey="other">Another tip.</NewDmTip>);
    expect(screen.queryByTestId('new-dm-tip-other')).toBeNull();
  });

  it('renders plain-English D&D jargon glossary entries', () => {
    render(<DmJargonGlossary />);
    const card = screen.getByTestId('dm-jargon-glossary');
    for (const item of DM_JARGON_GLOSSARY) {
      expect(card.textContent).toContain(item.term);
    }
  });
});
