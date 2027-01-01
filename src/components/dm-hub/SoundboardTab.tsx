import { useEffect, useState } from 'react';
import {
  readEventSfxSettings,
  saveEventSfxSettings,
  tabletopSoundboard,
  type AmbientPresetId,
  type EventSfxSettings,
  type SfxPresetId,
} from '../../engine/soundboard';
import { useContextMenu } from '../ContextMenuProvider';

export function SoundboardTab() {
  const contextMenu = useContextMenu();
  const [activeAmbient, setActiveAmbient] = useState<AmbientPresetId | null>(() =>
    tabletopSoundboard.getActiveLoop()
  );
  const [boardVol, setBoardVol] = useState(() => tabletopSoundboard.getVolume());
  const [customAudioUrl, setCustomAudioUrl] = useState<string | null>(null);
  const [customAudioName, setCustomAudioName] = useState('');
  const [loopCustomAudio, setLoopCustomAudio] = useState(true);
  const [eventSfx, setEventSfx] = useState<EventSfxSettings>(() => readEventSfxSettings());

  const toggleEventSfx = (key: keyof EventSfxSettings, preview: SfxPresetId) => {
    const next = { ...eventSfx, [key]: !eventSfx[key] };
    setEventSfx(next);
    saveEventSfxSettings(next);
    if (next[key]) tabletopSoundboard.playSfx(preview);
  };

  useEffect(() => {
    return tabletopSoundboard.subscribe(setActiveAmbient);
  }, []);

  useEffect(() => {
    return () => {
      if (customAudioUrl) URL.revokeObjectURL(customAudioUrl);
    };
  }, [customAudioUrl]);

  return (
    <div className="forge-grid-2 dm-hub__grid-2">
      <div className="card forge-stack">
        <div className="forge-section-label">AMBIENT LOOPS (OFFLINE WEB AUDIO)</div>
        <label className="forge-row">
          <span className="forge-label">MASTER VOLUME</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={boardVol}
            onChange={(e) => {
              const v = Number.parseFloat(e.target.value);
              setBoardVol(v);
              tabletopSoundboard.setVolume(v);
            }}
          />
          <span className="badge tabular">{Math.round(boardVol * 100)}%</span>
        </label>
        <div className="pill-row">
          {(
            [
              ['tavern', 'Tavern Hearth'],
              ['rain', 'Steady Rain'],
              ['dungeon', 'Deep Dungeon'],
              ['battle', 'Tense Battle'],
            ] as Array<[AmbientPresetId, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`pill ${activeAmbient === id ? 'active' : ''}`}
              onClick={() => setActiveAmbient(tabletopSoundboard.toggleAmbient(id))}
              onContextMenu={(e) =>
                contextMenu.openFromEvent(e, `${label} loop`, [
                  { key: 'g-amb', group: label },
                  {
                    key: 'toggle',
                    label: activeAmbient === id ? 'Stop loop' : 'Play loop',
                    onSelect: () => setActiveAmbient(tabletopSoundboard.toggleAmbient(id)),
                  },
                  ...(activeAmbient
                    ? [
                        {
                          key: 'stop-all',
                          label: 'Stop ambient audio',
                          danger: true,
                          onSelect: () => {
                            tabletopSoundboard.stopAmbient();
                            setActiveAmbient(null);
                          },
                        },
                      ]
                    : []),
                ])
              }
            >
              {activeAmbient === id ? `Playing: ${label}` : label}
            </button>
          ))}
          {activeAmbient && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                tabletopSoundboard.stopAmbient();
                setActiveAmbient(null);
              }}
            >
              Stop Ambient
            </button>
          )}
        </div>
      </div>

      <div className="card forge-stack">
        <div className="forge-section-label">ONE-SHOT SFX &amp; LOCAL TRACK PLAYER</div>
        <div className="pill-row">
          {(
            [
              ['sword', 'Sword Clash'],
              ['fireball', 'Fireball'],
              ['thunder', 'Thunder'],
              ['door', 'Door Creak'],
              ['coins', 'Coins'],
              ['fanfare', 'Victory Fanfare'],
            ] as Array<[SfxPresetId, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="btn"
              onClick={() => tabletopSoundboard.playSfx(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="forge-row wrap">
          <label className="btn clickable">
            Load Local Audio Track (MP3/WAV/OGG)
            <input
              type="file"
              accept="audio/*"
              className="is-hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setCustomAudioUrl(URL.createObjectURL(f));
                setCustomAudioName(f.name);
                e.target.value = '';
              }}
            />
          </label>
          <label className="forge-row gap-1 text-sm">
            <input
              type="checkbox"
              checked={loopCustomAudio}
              onChange={(e) => setLoopCustomAudio(e.target.checked)}
            />
            Loop track
          </label>
          {customAudioName && <span className="muted-label">{customAudioName}</span>}
        </div>
        {customAudioUrl && (
          <audio controls loop={loopCustomAudio} src={customAudioUrl} className="dm-hub__audio" />
        )}
      </div>

      <div className="card forge-stack">
        <div className="forge-section-label">AUTO EVENT TRIGGERS</div>
        <p className="muted-label text-sm">
          Automatically play an offline sound cue when a roll or spell hits the game log.
        </p>
        <div className="pill-row">
          {([
            ['crit', 'Nat 20 → Fanfare', 'fanfare'],
            ['fumble', 'Nat 1 → Thunder', 'thunder'],
            ['spellCast', 'Spell Cast → Fireball', 'fireball'],
            ['zeroHp', '0 HP / Downed → Sword', 'sword'],
            ['initiative', 'Initiative → Horn', 'initiative'],
            ['loot', 'Loot / Coin → Coins', 'coins'],
          ] as Array<[keyof EventSfxSettings, string, SfxPresetId]>).map(([key, label, preview]) => (
            <button
              key={key}
              type="button"
              aria-pressed={Boolean(eventSfx[key])}
              className={`pill ${eventSfx[key] ? 'active' : ''}`}
              onClick={() => toggleEventSfx(key, preview)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
