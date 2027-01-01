import { useState } from 'react';
import { pickImage } from '../../lib/image-upload';
import type { CampaignRecord, WorldMapPin } from '../../types/campaign';
import { TravelCalculatorCard } from './TravelCalculatorCard';

interface WorldMapTabProps {
  campaign: CampaignRecord;
  onSetWorldMapImage?: (dataUrl: string | undefined) => void;
  onUpsertWorldMapPin?: (pin: WorldMapPin) => void;
  onDeleteWorldMapPin?: (pinId: string) => void;
  onAdvanceClock?: (deltaMinutes: number) => void;
  onSetWeather?: (weather: string) => void;
  onJumpToBinder?: (query: string) => void;
  onJumpToShop?: (shopId: string) => void;
}

export function WorldMapTab({
  campaign,
  onSetWorldMapImage,
  onUpsertWorldMapPin,
  onDeleteWorldMapPin,
  onAdvanceClock,
  onSetWeather,
  onJumpToBinder,
  onJumpToShop,
}: WorldMapTabProps) {
  const [pinLabel, setPinLabel] = useState('');
  const [pinKind, setPinKind] = useState<WorldMapPin['kind']>('location');
  const [pinEntryId, setPinEntryId] = useState('');
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);

  return (
    <div className="forge-stack">
      <div className="card forge-row-between wrap gap-3">
        <div className="forge-row wrap">
          <label className="btn clickable">
            Upload World / Region Map
            <input
              type="file"
              accept="image/*"
              className="is-hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                pickImage(file, 'map', (url) => onSetWorldMapImage?.(url));
                e.target.value = '';
              }}
            />
          </label>
          {campaign.worldMapImageDataUrl && (
            <button type="button" className="btn" onClick={() => onSetWorldMapImage?.(undefined)}>
              Clear World Map
            </button>
          )}
        </div>
        <div className="forge-row wrap">
          <input
            type="text"
            className="forge-input dm-hub__input-12"
            placeholder="Next pin label..."
            value={pinLabel}
            onChange={(e) => setPinLabel(e.target.value)}
          />
          <select
            aria-label="World map pin type"
            className="forge-input"
            value={pinKind}
            onChange={(e) => setPinKind(e.target.value as WorldMapPin['kind'])}
          >
            <option value="location">Location</option>
            <option value="quest">Quest</option>
            <option value="npc">NPC</option>
            <option value="danger">Danger</option>
          </select>
          <select
            aria-label="Link pin to binder entry"
            className="forge-input"
            value={pinEntryId}
            onChange={(e) => setPinEntryId(e.target.value)}
          >
            <option value="">Link Binder Note (optional)</option>
            {campaign.entries.map((ent) => (
              <option key={ent.id} value={ent.id}>
                {ent.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        className="card dm-hub__card-3"
        onClick={(e) => {
          if (!onUpsertWorldMapPin) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const xPct = Math.max(2, Math.min(98, ((e.clientX - rect.left) / rect.width) * 100));
          const yPct = Math.max(2, Math.min(98, ((e.clientY - rect.top) / rect.height) * 100));
          const newPin: WorldMapPin = {
            id: `pin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            xPct: Number(xPct.toFixed(1)),
            yPct: Number(yPct.toFixed(1)),
            label: pinLabel.trim() || `Pin ${(campaign.worldMapPins?.length ?? 0) + 1}`,
            kind: pinKind,
            entryId: pinEntryId || undefined,
          };
          onUpsertWorldMapPin(newPin);
          setSelectedPinId(newPin.id);
          setPinLabel('');
        }}
      >
        {campaign.worldMapImageDataUrl ? (
          <img
            src={campaign.worldMapImageDataUrl}
            alt="Campaign World Map"
            className="dm-hub__img-2"
          />
        ) : (
          <div className="forge-muted dm-hub__muted">
            Upload a region/world map above, or click anywhere on this canvas to drop interactive campaign pins.
          </div>
        )}

        {(campaign.worldMapPins ?? []).map((pin) => {
          const bg =
            pin.kind === 'danger'
              ? 'var(--accent-red-dark)'
              : pin.kind === 'quest'
                ? 'var(--accent-amber-dark)'
                : pin.kind === 'npc'
                  ? 'var(--accent-purple-dark)'
                  : 'var(--accent-blue-dark)';
          return (
            <button
              key={pin.id}
              type="button"
              className="dm-hub__button" style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%`, background: bg, border: selectedPinId === pin.id ? '2px solid var(--text-primary-dark)' : '1px solid var(--bg-base-dark)' }}
              onClick={(ev) => {
                ev.stopPropagation();
                setSelectedPinId(pin.id);
              }}
            >
              {pin.label}
            </button>
          );
        })}
      </div>

      {selectedPinId && (() => {
        const activePin = (campaign.worldMapPins ?? []).find((p) => p.id === selectedPinId);
        if (!activePin) return null;
        const linked = activePin.entryId
          ? campaign.entries.find((e) => e.id === activePin.entryId)
          : undefined;
        const linkedShops = activePin.entryId
          ? (campaign.shops ?? []).filter((s) => s.locationEntryId === activePin.entryId)
          : [];
        return (
          <div className="card forge-row-between wrap gap-3">
            <div>
              <strong>{activePin.label}</strong>{' '}
              <span className="badge">{activePin.kind.toUpperCase()}</span>
              {linked && (
                <div className="muted-label">
                  Linked Binder Note: <strong>{linked.title}</strong> — {linked.summary}
                </div>
              )}
              {linkedShops.length > 0 && (
                <div className="forge-row wrap gap-2" aria-label="Linked shops">
                  <span className="muted-label">Shops:</span>
                  {linkedShops.map((shop) =>
                    onJumpToShop ? (
                      <button
                        key={shop.id}
                        type="button"
                        className="pill"
                        onClick={() => onJumpToShop(shop.id)}
                      >
                        {shop.name}
                      </button>
                    ) : (
                      <span key={shop.id} className="badge">
                        {shop.name}
                      </span>
                    )
                  )}
                </div>
              )}
            </div>
            <div className="forge-row wrap gap-2">
              {linked && onJumpToBinder && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => onJumpToBinder(linked.title)}
                >
                  Open in Binder
                </button>
              )}
              {linkedShops.length === 1 && onJumpToShop && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => onJumpToShop(linkedShops[0]!.id)}
                >
                  Open Linked Shop
                </button>
              )}
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  onDeleteWorldMapPin?.(activePin.id);
                  setSelectedPinId(null);
                }}
              >
                Remove Pin
              </button>
            </div>
          </div>
        );
      })()}

      <TravelCalculatorCard
        weather={campaign.clock?.weather}
        onAdvanceClock={onAdvanceClock}
        onSetWeather={onSetWeather}
      />
    </div>
  );
}
