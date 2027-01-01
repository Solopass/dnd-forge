/** Fired on `window` when a new version of the app has been installed in the background. */
export const SW_UPDATE_EVENT = 'sidereroll-sw-update';

interface WorkerLike {
  state: string;
  addEventListener(type: 'statechange', listener: () => void): void;
}

interface RegistrationLike {
  installing: WorkerLike | null;
  addEventListener(type: 'updatefound', listener: () => void): void;
}

/**
 * Calls `onUpdate` once a new worker finishes installing while an older one already controls the page.
 * The very first install (no controller yet) is not an update, so it stays quiet.
 */
export function watchForServiceWorkerUpdate(
  registration: RegistrationLike,
  hasController: () => boolean,
  onUpdate: () => void
): void {
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && hasController()) onUpdate();
    });
  });
}

export function announceUpdate(): void {
  window.dispatchEvent(new Event(SW_UPDATE_EVENT));
}
