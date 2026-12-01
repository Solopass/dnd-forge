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
    const clear = () => setRequest(null);
    window.addEventListener('afterprint', clear, { once: true });
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        try {
          window.print();
        } catch {
          clear();
        }
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.removeEventListener('afterprint', clear);
    };
  }, [request]);

  const printDocument = useCallback((next: PrintRequest) => setRequest(next), []);
  return { printRequest: request, printDocument };
}
