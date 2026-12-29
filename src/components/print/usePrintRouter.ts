import { useCallback, useEffect, useState } from 'react';
import type { PrintRequest } from '../../engine/print-model';

/**
 * The print router: `printDocument(request)` mounts the print root for that request, waits two
 * frames so it is laid out, opens the browser's print dialog, and clears the request on `afterprint`.
 */
export function usePrintRouter() {
  const [request, setRequest] = useState<PrintRequest | null>(null);

  useEffect(() => {
    if (!request) return;
    let cleared = false;
    let fallbackTimer = 0;
    const clear = () => {
      if (cleared) return;
      cleared = true;
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
      setRequest(null);
    };
    const onFocus = () => {
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
      fallbackTimer = window.setTimeout(clear, 1500);
    };
    window.addEventListener('afterprint', clear, { once: true });
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        window.addEventListener('focus', onFocus, { once: true });
        try {
          window.print();
        } catch {
          clear();
        }
      });
    });
    return () => {
      cleared = true;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
      window.removeEventListener('afterprint', clear);
      window.removeEventListener('focus', onFocus);
    };
  }, [request]);

  const printDocument = useCallback((next: PrintRequest) => setRequest(next), []);
  return { printRequest: request, printDocument };
}
