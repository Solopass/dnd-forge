import { useEffect, useState } from 'react';
import { SW_UPDATE_EVENT } from '../../lib/sw-update';

/** Shown when a new version was downloaded in the background. Reload switches to it; Later hides it until the next update. */
export function UpdateBanner() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const on = () => setReady(true);
    window.addEventListener(SW_UPDATE_EVENT, on);
    return () => window.removeEventListener(SW_UPDATE_EVENT, on);
  }, []);
  if (!ready) return null;
  return (
    <div className="subpanel forge-row-between" role="status" aria-label="Update available">
      <span>
        <strong>A new version is ready.</strong> Reload when you are between fights to use it.
      </span>
      <span className="forge-row">
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          Reload
        </button>
        <button type="button" className="btn" onClick={() => setReady(false)}>
          Later
        </button>
      </span>
    </div>
  );
}
