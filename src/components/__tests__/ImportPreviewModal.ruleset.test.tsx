// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ImportPreviewModal } from '../ImportPreviewModal';
import { installDialogPolyfill } from './dialogPolyfill';
import { planEntityImport } from '../../engine/import-preview';
import type { PendingImport, RulesetChoice } from '../../state/store/core';

installDialogPolyfill();
afterEach(cleanup);

const pendingWith = (rulesetChoice?: RulesetChoice): PendingImport => ({
  label: 'character',
  plan: planEntityImport([], []),
  commit: async () => undefined,
  ...(rulesetChoice ? { rulesetChoice } : {}),
});

describe('import preview: 2014 / 2024 choice', () => {
  it('shows no choice for an import that has none', () => {
    render(<ImportPreviewModal pending={pendingWith()} onChooseRuleset={vi.fn()} onImport={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByTestId('import-ruleset')).toBeNull();
    expect((screen.getByRole('button', { name: 'Import' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('nothing picked: two labelled radios, Import disabled, a pick is reported', () => {
    const onChoose = vi.fn();
    render(
      <ImportPreviewModal
        pending={pendingWith({ suggested: null, reason: 'No clear sign of which rules this sheet uses.', selected: null, characters: 1 })}
        onChooseRuleset={onChoose}
        onImport={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(screen.getByRole('radiogroup', { name: 'Rules edition' })).toBeTruthy();
    const r2014 = screen.getByLabelText(/2014 rules/) as HTMLInputElement;
    const r2024 = screen.getByLabelText(/2024 rules/) as HTMLInputElement;
    expect(r2014.checked || r2024.checked).toBe(false);
    expect((screen.getByRole('button', { name: 'Import' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('import-ruleset-needed')).toBeTruthy();
    fireEvent.click(r2024);
    expect(onChoose).toHaveBeenCalledWith('2024');
  });

  it('a suggestion is preselected with its reason and Import is enabled', () => {
    render(
      <ImportPreviewModal
        pending={pendingWith({ suggested: '2024', reason: 'A weapon lists the mastery "Sap".', selected: '2024', characters: 2 })}
        onChooseRuleset={vi.fn()}
        onImport={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect((screen.getByLabelText(/2024 rules/) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByTestId('import-ruleset-reason').textContent).toMatch(/Suggested: 2024\. A weapon lists the mastery "Sap"\..*all 2 characters/);
    expect((screen.getByRole('button', { name: 'Import' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
