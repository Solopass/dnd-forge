import { useEffect, useRef, useState } from 'react';
import { ToastMessage } from '../state/useSheetStore';

interface ToastStackProps {
  toasts: ToastMessage[];
  suppressToasts: boolean;
  onDismiss: (id: string) => void;
  /** The store's current `undoToken`: a toast offers Undo only while its own token still equals it. */
  undoToken?: number;
  onUndo?: () => void;
}

function ToastItem({
  toast,
  onDismiss,
  onFocusDismissNext,
  onUndo,
}: {
  toast: ToastMessage;
  onDismiss: (id: string) => void;
  onFocusDismissNext: (dismissedId: string) => void;
  /** Set only while this toast's undo step is still the newest one. */
  onUndo?: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(false);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    const el = ref.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el) return;
    try {
      if (typeof el.showPopover === 'function') {
        el.showPopover();
      } else {
        el.classList.add(':popover-open');
      }
    } catch {
      el.classList.add(':popover-open');
    }
    try {
      const nav = navigator as unknown as { ariaNotify?: (msg: string) => void };
      nav.ariaNotify?.(toast.text);
    } catch {
      // ignore if ariaNotify unsupported
    }
    return () => {
      try {
        el.hidePopover?.();
      } catch {
        // ignore
      }
    };
  }, [toast.text]);

  useEffect(() => {
    if (hovered || pausedRef.current) return;
    const timer = setTimeout(() => {
      onDismiss(toast.id);
    }, toast.undoToken !== undefined || toast.undoAction || toast.action ? 8000 : 5000); // action/Undo offers stay a little longer
    return () => clearTimeout(timer);
  }, [toast.id, toast.count, toast.undoToken, toast.undoAction, toast.action, hovered, onDismiss]);

  return (
    <div
      ref={ref}
      popover="manual"
      data-toast-id={toast.id}
      className={`toast-card toast-${toast.tone}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => {
        pausedRef.current = true;
      }}
      onBlur={() => {
        pausedRef.current = false;
      }}
    >
      <span className="toast-text">
        {toast.text}
        {toast.count && toast.count > 1 ? ` (×${toast.count})` : ''}
      </span>
      {toast.action && (
        <button
          type="button"
          className="btn toast-undo"
          onClick={() => {
            onFocusDismissNext(toast.id);
            onDismiss(toast.id);
            toast.action!.onClick();
          }}
        >
          {toast.action.label}
        </button>
      )}
      {onUndo && (
        <button
          type="button"
          className="btn toast-undo"
          data-toast-undo
          onClick={() => {
            onFocusDismissNext(toast.id);
            onDismiss(toast.id);
            onUndo();
          }}
        >
          Undo
        </button>
      )}
      <button
        type="button"
        className="btn toast-close"
        aria-label="Dismiss notification"
        onClick={() => {
          onFocusDismissNext(toast.id);
          onDismiss(toast.id);
        }}
      >
        ×
      </button>
    </div>
  );
}

export function ToastStack({ toasts, suppressToasts, onDismiss, undoToken, onUndo }: ToastStackProps) {
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (toasts.length === 1 && document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
  }, [toasts.length]);

  const handleFocusDismissNext = (dismissedId: string) => {
    const remaining = toasts.filter((t) => t.id !== dismissedId);
    const nextToast = remaining[0];
    if (nextToast) {
      const nextBtn = document.querySelector<HTMLButtonElement>(
        `[data-toast-id="${nextToast.id}"] .toast-close`
      );
      nextBtn?.focus();
    } else if (previousFocusRef.current?.isConnected) {
      previousFocusRef.current.focus();
    }
  };

  if (suppressToasts || toasts.length === 0) {
    return (
      <div className="toast-region" role="region" aria-label="Notifications">
        <p className="sr-only">Screen reader notifications</p>
        <div className="sr-only" aria-live="polite" />
      </div>
    );
  }

  return (
    <div className="toast-region" role="region" aria-label="Notifications">
      <p className="sr-only">Screen reader notifications</p>
      <div className="sr-only" aria-live="polite">
        {toasts[0]?.text ?? ''}
      </div>
      {toasts.map((t) => (
        <ToastItem
          key={t.id}
          toast={t}
          onDismiss={onDismiss}
          onFocusDismissNext={handleFocusDismissNext}
          onUndo={t.undoAction ?? (onUndo && t.undoToken !== undefined && t.undoToken === undoToken ? onUndo : undefined)}
        />
      ))}
    </div>
  );
}
