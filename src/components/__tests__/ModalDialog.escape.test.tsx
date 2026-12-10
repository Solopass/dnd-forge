// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { ModalDialog } from '../ModalDialog';
import { installDialogPolyfill } from './dialogPolyfill';

installDialogPolyfill();

describe('Esc closes the topmost dialog wherever focus is', () => {
  afterEach(cleanup);

  it('closes a dialog when focus is on the document body', () => {
    const onClose = vi.fn();
    render(
      <ModalDialog isOpen onClose={onClose} title="One">
        <p>plain text</p>
      </ModalDialog>
    );
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes only the top one of two open dialogs', () => {
    const closeA = vi.fn();
    const closeB = vi.fn();
    render(
      <>
        <ModalDialog isOpen onClose={closeA} title="A">
          a
        </ModalDialog>
        <ModalDialog isOpen onClose={closeB} title="B">
          b
        </ModalDialog>
      </>
    );
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(closeB).toHaveBeenCalledTimes(1);
    expect(closeA).not.toHaveBeenCalled();
  });

  it('leaves Esc alone when something already handled it (battlemap ruler)', () => {
    const onClose = vi.fn();
    render(
      <ModalDialog isOpen onClose={onClose} title="Map">
        map
      </ModalDialog>
    );
    const handler = (e: KeyboardEvent) => e.preventDefault();
    window.addEventListener('keydown', handler, true);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    window.removeEventListener('keydown', handler, true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does nothing once the dialog is closed', () => {
    const onClose = vi.fn();
    const view = render(
      <ModalDialog isOpen onClose={onClose} title="One">
        x
      </ModalDialog>
    );
    view.rerender(
      <ModalDialog isOpen={false} onClose={onClose} title="One">
        x
      </ModalDialog>
    );
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
});
