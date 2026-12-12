/** Makes a browser-like global for the store when there is none (the `bun run sim` command; tests already have one). */
import 'fake-indexeddb/auto';
import { JSDOM } from 'jsdom';

export function installDom(): void {
  const g = globalThis as unknown as Record<string, unknown>;
  if (typeof g.document === 'undefined') {
    const { window } = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1/' });
    for (const key of ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'HTMLElement', 'Element', 'Node', 'DOMParser', 'Blob', 'File', 'FileReader']) {
      Object.defineProperty(g, key, { value: key === 'window' ? window : (window as unknown as Record<string, unknown>)[key], configurable: true, writable: true });
    }
  }
  // nothing in a simulation may reach the network
  g.fetch = () => Promise.reject(new Error('network is off in the combat simulator'));
}
