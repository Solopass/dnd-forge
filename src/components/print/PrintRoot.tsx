import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { PrintRequest } from '../../engine/print-model';
import type { SheetStore } from '../app/types';
import type { AppUi } from '../app/useAppUiState';
import { PrintContent } from './PrintContent';

/** Mounted only while printing. Print CSS hides the rest of the page while `print-doc-mode` is set. */
export function PrintRoot({ request, store, ui }: { request: PrintRequest | null; store: SheetStore; ui: AppUi }) {
  useEffect(() => {
    if (!request) return;
    document.body.classList.add('print-doc-mode');
    return () => document.body.classList.remove('print-doc-mode');
  }, [request]);
  if (!request) return null;
  return createPortal(
    <div id="print-root" data-print-kind={request.kind}>
      <PrintContent request={request} store={store} ui={ui} />
    </div>,
    document.body
  );
}
