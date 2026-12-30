// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { PlayerDisplayApp, weatherEffectKind } from '../PlayerDisplayApp';

vi.mock('../BattlemapModal', () => ({
  BattlemapModal: () => <div data-testid="mock-battlemap" />,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('weatherEffectKind', () => {
  it('maps World Clock weather strings to overlay kinds', () => {
    expect(weatherEffectKind('Clear Skies')).toBeNull();
    expect(weatherEffectKind('Overcast & Wind')).toBeNull();
    expect(weatherEffectKind('Heavy Rain (Lightly Obscured)')).toBe('rain');
    expect(weatherEffectKind('Thunderstorm')).toBe('storm');
    expect(weatherEffectKind('Dense Fog (Heavily Obscured)')).toBe('fog');
    expect(weatherEffectKind('Blizzard / Extreme Cold')).toBe('snow');
  });
});

describe('PlayerDisplayApp weather overlay', () => {
  it('renders a live weather badge and overlay when synced from DM BroadcastChannel', () => {
    let instance: { onmessage: ((evt: MessageEvent) => void) | null } | null = null;
    class MockBroadcastChannel {
      onmessage: ((evt: MessageEvent) => void) | null = null;
      constructor() {
        instance = this;
      }
      postMessage() {}
      close() {}
    }
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

    const { container } = render(<PlayerDisplayApp />);
    expect(container.querySelector('.player-display-weather')).toBeNull();

    act(() => {
      instance?.onmessage?.({
        data: {
          type: 'sync_state',
          weather: 'Thunderstorm',
          pings: [],
        },
      } as MessageEvent);
    });

    expect(screen.getByTestId('player-display-weather-badge').textContent).toBe('Thunderstorm');
    expect(container.querySelector('[data-weather="storm"]')).not.toBeNull();
  });
});
