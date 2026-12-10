import { ReactNode, useEffect, useId, useRef } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

// Open dialogs, oldest first. Esc closes only the last one, wherever focus is.
const openStack: symbol[] = [];

interface ModalDialogProps {
  isOpen: boolean;
  title: ReactNode;
  wide?: boolean;
  /** Extra class on the dialog (the Compendium uses a bigger one). */
  className?: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Native top-layer modal dialog using `<dialog>` + `showModal()` and `closedby="any"`.
 * Includes a pointerdown/pointerup bounding-box fallback for browsers without `closedBy`.
 */
export function ModalDialog({ isOpen, title, wide, className, onClose, children }: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Esc anywhere in the document closes the topmost open dialog (focus can sit on the body after a click on plain text).
  useEffect(() => {
    if (!isOpen) return;
    const me = Symbol('dialog');
    openStack.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (openStack[openStack.length - 1] !== me) return;
      e.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const i = openStack.indexOf(me);
      if (i >= 0) openStack.splice(i, 1);
    };
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      if (isOpen) {
        onClose();
      }
    };

    dialog.addEventListener('close', handleClose);
    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className={[wide ? 'forge-dialog forge-dialog-wide' : 'forge-dialog', className].filter(Boolean).join(' ')}
      aria-labelledby={titleId}
      onKeyDown={(e) => {
        // A native modal lets Tab step out to the browser's own toolbar between the last and first control,
        // which reads as a blank, unnamed stop. Wrap inside the dialog instead.
        if (e.key !== 'Tab') return;
        const dialog = dialogRef.current;
        if (!dialog) return;
        const stops = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
          (el) => el.getClientRects().length > 0 && el.closest('dialog') === dialog
        );
        const first = stops[0];
        const last = stops[stops.length - 1];
        if (!first || !last) return;
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === dialog)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {isOpen && (
        <>
          <div className="forge-dialog-header">
            <h1 id={titleId} className="forge-dialog-title">
              {title}
            </h1>
            <button type="button" className="btn" onClick={onClose}>
              Close (Esc)
            </button>
          </div>
          <div className="forge-dialog-body">{children}</div>
        </>
      )}
    </dialog>
  );
}
