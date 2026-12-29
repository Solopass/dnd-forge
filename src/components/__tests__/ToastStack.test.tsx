// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ToastStack } from '../ToastStack';

describe('ToastStack', () => {
  afterEach(cleanup);

  it('renders repeat count suffix when a toast is merged', () => {
    render(
      <ToastStack
        toasts={[
          { id: 't1', text: 'Saved character', tone: 'info', count: 3 },
        ]}
        suppressToasts={false}
        onDismiss={vi.fn()}
      />
    );
    expect(screen.getByText('Saved character (×3)')).toBeTruthy();
  });

  it('does not render a count suffix for single toasts', () => {
    render(
      <ToastStack
        toasts={[
          { id: 't1', text: 'Rolled initiative', tone: 'roll' },
        ]}
        suppressToasts={false}
        onDismiss={vi.fn()}
      />
    );
    expect(screen.getAllByText('Rolled initiative').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/×1/)).toBeNull();
  });
});
