export type AmbientPresetId = 'tavern' | 'rain' | 'dungeon' | 'battle';

export type SfxPresetId = 'sword' | 'fireball' | 'thunder' | 'door' | 'fanfare' | 'coins' | 'initiative';

const CUSTOM_INITIATIVE_SFX_KEY = 'sidereroll-initiative-sfx-url';

/** Allows relative paths (`./`, `/`) or safe audio URL schemes (`https:`, `http:`, `blob:`, `data:audio/`). */
export function isSafeAudioUrl(raw: string): boolean {
  const clean = raw.trim();
  if (!clean) return true;
  if (clean.startsWith('./') || clean.startsWith('/')) return !clean.startsWith('//');
  const lower = clean.toLowerCase();
  if (lower.startsWith('data:audio/')) return true;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'blob:';
  } catch {
    return false;
  }
}

export function getCustomInitiativeSoundUrl(): string {
  try {
    const stored = localStorage.getItem(CUSTOM_INITIATIVE_SFX_KEY) ?? '';
    return isSafeAudioUrl(stored) ? stored : '';
  } catch {
    return '';
  }
}

export function setCustomInitiativeSoundUrl(url: string): boolean {
  try {
    const clean = url.trim();
    if (!isSafeAudioUrl(clean)) return false;
    if (clean) {
      localStorage.setItem(CUSTOM_INITIATIVE_SFX_KEY, clean);
    } else {
      localStorage.removeItem(CUSTOM_INITIATIVE_SFX_KEY);
    }
    return true;
  } catch {
    return false;
  }
}

export interface EventSfxSettings {
  crit: boolean;
  fumble: boolean;
  spellCast: boolean;
  zeroHp?: boolean;
  initiative?: boolean;
  loot?: boolean;
}

export const EVENT_SFX_STORAGE_KEY = 'sidereroll-event-sfx';
export const DEFAULT_EVENT_SFX: EventSfxSettings = {
  crit: false,
  fumble: false,
  spellCast: false,
  zeroHp: false,
  initiative: false,
  loot: false,
};

export function readEventSfxSettings(): EventSfxSettings {
  try {
    const raw = localStorage.getItem(EVENT_SFX_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_EVENT_SFX };
    const parsed = JSON.parse(raw) as Partial<EventSfxSettings>;
    return {
      crit: Boolean(parsed.crit),
      fumble: Boolean(parsed.fumble),
      spellCast: Boolean(parsed.spellCast),
      zeroHp: Boolean(parsed.zeroHp),
      initiative: Boolean(parsed.initiative),
      loot: Boolean(parsed.loot),
    };
  } catch {
    return { ...DEFAULT_EVENT_SFX };
  }
}

export function saveEventSfxSettings(next: EventSfxSettings): void {
  try {
    localStorage.setItem(EVENT_SFX_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

/**
 * Picks an automatic SFX preset for a newly logged console line based on the user's
 * event-trigger settings. Returns null when nothing should play.
 */
export function resolveSfxForLogLine(
  line: { text: string; tone?: string; card?: { d20?: { kept: number[] } } },
  settings: EventSfxSettings
): SfxPresetId | null {
  const natural = line.card?.d20?.kept[0];
  if (settings.crit && (natural === 20 || line.tone === 'crit')) {
    return 'fanfare';
  }
  if (settings.fumble && (natural === 1 || line.tone === 'fumble')) {
    return 'thunder';
  }
  if (settings.zeroHp && /\b(drops? to 0|dropped to 0|defeated|is dead|slain)\b|\b(?<!no longer )unconscious\b/i.test(line.text)) {
    return 'sword';
  }
  if (settings.initiative && /\binitiative\b/i.test(line.text)) {
    return 'initiative';
  }
  if (settings.loot && /\b(\d+\s*(?:gp|sp|cp|ep|pp)|loot|treasure)\b/i.test(line.text)) {
    return 'coins';
  }
  if (settings.spellCast && /\bcasts?\b|\bspell slot\b/i.test(line.text)) {
    return 'fireball';
  }
  return null;
}

class TabletopSoundboard {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private activeLoopId: AmbientPresetId | null = null;
  private customAudio: HTMLAudioElement | null = null;
  private volume = 0.35;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext;
    if (!Ctor) return null;
    this.ctx ??= new Ctor();
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.masterGain) {
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  private listeners = new Set<(loop: AmbientPresetId | null) => void>();

  private notifyListeners(): void {
    for (const listener of this.listeners) listener(this.activeLoopId);
  }

  subscribe(listener: (loop: AmbientPresetId | null) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getActiveLoop(): AmbientPresetId | null {
    return this.activeLoopId;
  }

  getVolume(): number {
    return this.volume;
  }

  setVolume(next: number): void {
    if (!Number.isFinite(next)) return;
    this.volume = Math.max(0, Math.min(1, next));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
    }
  }

  stopAmbient(): void {
    const hadLoop = this.activeLoopId !== null;
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          (node as AudioScheduledSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // ignore already-stopped audio nodes
      }
    }
    this.activeNodes = [];
    this.activeLoopId = null;
    if (hadLoop) this.notifyListeners();
  }

  toggleAmbient(preset: AmbientPresetId): AmbientPresetId | null {
    if (this.activeLoopId === preset) {
      this.stopAmbient();
      return null;
    }
    this.stopAmbient();
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) {
      return null;
    }

    try {
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        output[i] = (lastOut + 0.04 * white) / 1.04;
        lastOut = output[i]!;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      const loopGain = ctx.createGain();

      if (preset === 'rain') {
        filter.type = 'bandpass';
        filter.frequency.value = 1400;
        filter.Q.value = 0.7;
        loopGain.gain.value = 0.45;
      } else if (preset === 'tavern') {
        filter.type = 'lowpass';
        filter.frequency.value = 420;
        loopGain.gain.value = 0.35;
      } else if (preset === 'dungeon') {
        filter.type = 'lowpass';
        filter.frequency.value = 180;
        loopGain.gain.value = 0.4;
      } else {
        filter.type = 'bandpass';
        filter.frequency.value = 260;
        loopGain.gain.value = 0.35;
      }

      noise.connect(filter);
      filter.connect(loopGain);
      loopGain.connect(this.masterGain);
      noise.start();
      this.activeNodes.push(noise, filter, loopGain);

      if (preset === 'dungeon' || preset === 'battle') {
        const drone = ctx.createOscillator();
        const droneGain = ctx.createGain();
        drone.type = preset === 'battle' ? 'sawtooth' : 'sine';
        drone.frequency.value = preset === 'battle' ? 73.42 : 55;
        droneGain.gain.value = preset === 'battle' ? 0.07 : 0.09;
        drone.connect(droneGain);
        droneGain.connect(this.masterGain);
        drone.start();
        this.activeNodes.push(drone, droneGain);
      }
      this.activeLoopId = preset;
      this.notifyListeners();
      return preset;
    } catch {
      this.stopAmbient();
      return null;
    }
  }

  playSfx(sfx: SfxPresetId): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    try {
      const now = ctx.currentTime;
      const tone = (freq: number, offset: number, dur: number, type: OscillatorType, peak: number) => {
        if (!this.masterGain) return;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + offset);
        g.gain.setValueAtTime(0.0001, now + offset);
        g.gain.exponentialRampToValueAtTime(peak, now + offset + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(now + offset);
        osc.stop(now + offset + dur + 0.03);
      };

      if (sfx === 'sword') {
        tone(1100, 0, 0.08, 'sawtooth', 0.2);
        tone(740, 0.03, 0.14, 'triangle', 0.15);
      } else if (sfx === 'fireball') {
        tone(140, 0, 0.45, 'sawtooth', 0.25);
        tone(85, 0.08, 0.55, 'triangle', 0.25);
      } else if (sfx === 'thunder') {
        tone(95, 0, 0.65, 'sawtooth', 0.3);
        tone(55, 0.15, 0.7, 'sine', 0.3);
      } else if (sfx === 'door') {
        tone(190, 0, 0.24, 'sawtooth', 0.12);
        tone(165, 0.18, 0.22, 'sawtooth', 0.1);
      } else if (sfx === 'coins') {
        tone(1567.98, 0, 0.09, 'sine', 0.18);
        tone(2093, 0.06, 0.12, 'sine', 0.18);
      } else if (sfx === 'initiative') {
        tone(293.66, 0, 0.14, 'sawtooth', 0.18);
        tone(440, 0.11, 0.16, 'sawtooth', 0.2);
        tone(587.33, 0.22, 0.42, 'triangle', 0.24);
      } else {
        tone(523.25, 0, 0.15, 'triangle', 0.18);
        tone(659.25, 0.12, 0.15, 'triangle', 0.18);
        tone(783.99, 0.24, 0.32, 'triangle', 0.22);
      }
    } catch {
      // ignore audio restrictions
    }
  }

  playInitiativeAlertSound(overrideUrl?: string): void {
    if (this.volume <= 0) return;
    const url = (overrideUrl ?? getCustomInitiativeSoundUrl()).trim();
    if (url && isSafeAudioUrl(url) && typeof Audio !== 'undefined') {
      try {
        if (this.customAudio) {
          this.customAudio.pause();
          this.customAudio.currentTime = 0;
        }
        const audio = new Audio(url);
        audio.volume = Math.max(0, Math.min(1, this.volume));
        this.customAudio = audio;
        void audio.play().catch(() => {
          this.playSfx('initiative');
        });
        return;
      } catch {
        // fallback to synth horn
      }
    }
    this.playSfx('initiative');
  }
}

export const tabletopSoundboard = new TabletopSoundboard();
