import { useEffect, useState } from 'react';
import {
  tabletopSoundboard,
  type AmbientPresetId,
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
                if (customAudioUrl) URL.revokeObjectURL(customAudioUrl);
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
    </div>
  );
}
