// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TokenCropperModal } from '../TokenCropperModal';
import * as imageUpload from '../../lib/image-upload';

beforeAll(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.open = true;
    };
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close() {
      this.open = false;
    };
  }
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
});

describe('TokenCropperModal', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('ignores a stale in-flight Apply result if the modal closes before cropping resolves', async () => {
    let resolveCrop!: (url: string) => void;
    vi.spyOn(imageUpload, 'renderCircularTokenDataUrl').mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          resolveCrop = resolve;
        })
    );
    const onApply = vi.fn();
    const onClose = vi.fn();

    const { rerender } = render(
      <TokenCropperModal
        isOpen
        imageSrc="data:image/png;base64,AAAA"
        tokenName="Token A"
        onClose={onClose}
        onApply={onApply}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Apply Token' }));

    // Simulate closing/switching token while renderCircularTokenDataUrl is still pending.
    rerender(
      <TokenCropperModal
        isOpen={false}
        imageSrc="data:image/png;base64,BBBB"
        tokenName="Token B"
        onClose={onClose}
        onApply={onApply}
      />
    );

    resolveCrop('data:image/png;base64,CROPPED_A');
    await waitFor(() => expect(imageUpload.renderCircularTokenDataUrl).toHaveBeenCalledTimes(1));

    // Must not apply Token A's crop or invoke onClose after session changed.
    expect(onApply).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('supports keyboard zoom/pan and Dark/Light grid toggle', () => {
    render(
      <TokenCropperModal
        isOpen
        imageSrc="data:image/png;base64,AAAA"
        tokenName="Goblin"
        onClose={vi.fn()}
        onApply={vi.fn()}
      />
    );
    const canvas = screen.getByLabelText(/Circular token preview/i);
    fireEvent.keyDown(canvas, { key: '+' });
    expect(screen.getByText('Zoom (1.1×)')).toBeTruthy();

    fireEvent.wheel(canvas, { deltaY: -100 });
    expect(screen.getByText('Zoom (1.2×)')).toBeTruthy();

    const lightBtn = screen.getByRole('button', { name: 'Light Grid' });
    fireEvent.click(lightBtn);
    expect(lightBtn.getAttribute('aria-pressed')).toBe('true');
  });
});
