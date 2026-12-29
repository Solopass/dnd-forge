// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DiceTrayOverlay } from '../DiceTrayOverlay';

describe('DiceTrayOverlay', () => {
  it('renders nothing when disabled or when there is no roll', () => {
    const onDismiss = vi.fn();
    const { container, rerender } = render(
      <DiceTrayOverlay enabled={false} roll={{ id: '1', label: 'Attack', total: 17, sides: 20, natural: 14 }} onDismiss={onDismiss} />
    );
    expect(container.firstChild).toBeNull();

    rerender(<DiceTrayOverlay enabled={true} roll={null} onDismiss={onDismiss} />);
    expect(container.firstChild).toBeNull();
  });

  it('shows roll total, marks nat 20 crit, and dismisses on click', () => {
    const onDismiss = vi.fn();
    render(
      <DiceTrayOverlay
        enabled={true}
        roll={{ id: '2', label: 'Longsword', total: 26, formula: '1d20+6', sides: 20, natural: 20 }}
        onDismiss={onDismiss}
      />
    );
    const btn = screen.getByRole('button', { name: /Longsword: 26/i });
    expect(btn.className).toContain('dice-tray--crit');
    expect(screen.getByText('1d20+6')).toBeTruthy();
    fireEvent.click(btn);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
