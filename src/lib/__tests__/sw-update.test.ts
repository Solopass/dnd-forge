import { describe, expect, it, vi } from 'vitest';
import { watchForServiceWorkerUpdate } from '../sw-update';

function fakeRegistration() {
  const regListeners: Array<() => void> = [];
  const workerListeners: Array<() => void> = [];
  const worker = {
    state: 'installing',
    addEventListener: (_t: 'statechange', l: () => void) => void workerListeners.push(l),
  };
  const registration = {
    installing: worker as typeof worker | null,
    addEventListener: (_t: 'updatefound', l: () => void) => void regListeners.push(l),
  };
  return {
    registration,
    found: () => regListeners.forEach((l) => l()),
    setState: (s: string) => {
      worker.state = s;
      workerListeners.forEach((l) => l());
    },
  };
}

describe('watchForServiceWorkerUpdate', () => {
  it('announces an update only when an older worker already controls the page', () => {
    const r = fakeRegistration();
    const onUpdate = vi.fn();
    watchForServiceWorkerUpdate(r.registration, () => true, onUpdate);
    r.found();
    r.setState('installing');
    expect(onUpdate).not.toHaveBeenCalled();
    r.setState('installed');
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it('stays quiet on the first ever install', () => {
    const r = fakeRegistration();
    const onUpdate = vi.fn();
    watchForServiceWorkerUpdate(r.registration, () => false, onUpdate);
    r.found();
    r.setState('installed');
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('ignores updatefound with no installing worker', () => {
    const r = fakeRegistration();
    r.registration.installing = null;
    const onUpdate = vi.fn();
    watchForServiceWorkerUpdate(r.registration, () => true, onUpdate);
    expect(() => r.found()).not.toThrow();
    expect(onUpdate).not.toHaveBeenCalled();
  });
});
