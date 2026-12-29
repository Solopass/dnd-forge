// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ThemePreviewSandbox } from '../ThemePreviewSandbox';

describe('ThemePreviewSandbox', () => {
  it('renders contrast ratio, sample stats, and cycles mock d20 roll', () => {
    render(
      <ThemePreviewSandbox
        contrastRatio={9.4}
        contrastLevel="AAA"
        themeName="Obsidian Forge"
      />
    );

    expect(screen.getByText(/LIVE PREVIEW SANDBOX/i)).toBeTruthy();
    expect(screen.getByText(/Contrast 9\.4:1 \(AAA\)/i)).toBeTruthy();
    expect(screen.getByText('AC 16')).toBeTruthy();

    const dieBtn = screen.getByRole('button', { name: /Cycle sample d20 roll preview/i });
    expect(dieBtn.textContent).toContain('17');
    fireEvent.click(dieBtn);
    expect(dieBtn.textContent).toContain('20');
  });
});
