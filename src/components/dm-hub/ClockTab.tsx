import { useState } from 'react';
import { formatWorldClock } from '../../engine/dm-tools';
import {
  BASTION_ORDERS,
  bastionFacilityLimit,
  rollBastionEvent,
  type BastionEventResult,
  type BastionOrder,
} from '../../engine/downtime-rules';
import type { BastionFacility, BastionState, CampaignRecord, DowntimeProject } from '../../types/campaign';
import { useContextMenu } from '../ContextMenuProvider';
import { copyToClipboard } from '../ContextMenu';
import { NewDmTip } from './NewDmTip';

interface ClockTabProps {
  campaign: CampaignRecord;
  activeCharacterName: string;
  onAdvanceClock: (minutes: number) => void;
  onAddTimer: (label: string, minutes: number) => void;
  onSetWeather: (weather: string) => void;
  onUpsertDowntime?: (project: DowntimeProject) => void;
  onDeleteDowntime?: (projectId: string) => void;
  onAdvanceDowntime?: (days: number) => void;
  onLogBastionEvent?: (message: string) => void;
  onUpdateBastion?: (updater: (prev: BastionState) => BastionState) => void;
}

export function ClockTab({
  campaign,
  activeCharacterName,
  onAdvanceClock,
  onAddTimer,
  onSetWeather,
  onUpsertDowntime,
  onDeleteDowntime,
  onAdvanceDowntime,
  onLogBastionEvent,
  onUpdateBastion,
}: ClockTabProps) {
  const contextMenu = useContextMenu();
  const [timerLabel, setTimerLabel] = useState('');
  const [timerMins, setTimerMins] = useState('60');
  const [dtOwner, setDtOwner] = useState('');
  const [dtTitle, setDtTitle] = useState('');
  const [dtKind, setDtKind] = useState<DowntimeProject['kind']>('craft');
  const [dtBastionOrder, setDtBastionOrder] = useState<BastionOrder>('craft');
  const [dtDays, setDtDays] = useState('5');
  const [dtDaysEdited, setDtDaysEdited] = useState(false);
  const [lastBastionEvent, setLastBastionEvent] = useState<BastionEventResult | null>(null);
  const [facName, setFacName] = useState('');
  const [facKind, setFacKind] = useState<BastionFacility['kind']>('special');
  const [facSize, setFacSize] = useState<BastionFacility['size']>('roomy');
  const [facOrder, setFacOrder] = useState<BastionOrder>('craft');

  const bastion: BastionState = campaign.bastion ?? {
    name: `${activeCharacterName}'s Bastion`,
    ownerName: activeCharacterName,
    level: 5,
    defenders: 0,
    bastionPoints: 0,
    facilities: [],
  };
  const specialLimit = bastionFacilityLimit(bastion.level);
  const specialCount = bastion.facilities.filter((f) => f.kind === 'special').length;

  return (
    <div className="forge-stack">
      <NewDmTip tipKey="clock" title="What do I do next?">
        Use <strong>+10 min</strong> for exploring a dungeon room, <strong>+1 hr</strong> for a short rest, or <strong>+1 day</strong> when travelling or crafting. Downtime and Bastion turns advance automatically.
      </NewDmTip>
      <div className="forge-grid-2 dm-hub__grid-2">
        <div
          className="card forge-stack"
          onContextMenu={(e) =>
            contextMenu.openFromEvent(e, 'World clock actions', [
              { key: 'g-clk', group: formatWorldClock(campaign.clock) },
              { key: 'adv-1', label: 'Advance +1 min (10 rnds)', onSelect: () => onAdvanceClock(1) },
              { key: 'adv-10', label: 'Advance +10 min (Dungeon Turn)', onSelect: () => onAdvanceClock(10) },
              { key: 'adv-60', label: 'Advance +1 hr (Short Rest)', onSelect: () => onAdvanceClock(60) },
              { key: 'adv-480', label: 'Advance +8 hr (Long Rest)', onSelect: () => onAdvanceClock(480) },
              { key: 'adv-1440', label: 'Advance +1 day', onSelect: () => onAdvanceClock(1440) },
              {
                key: 'copy',
                label: 'Copy current date & time',
                onSelect: () => copyToClipboard(formatWorldClock(campaign.clock)),
              },
            ])
          }
        >
          <div className="forge-section-label">WORLD CLOCK &amp; REST PACING</div>
          <div className="tabular dm-hub__tabular">
            {formatWorldClock(campaign.clock)}
          </div>
          <label className="forge-field">
            <span className="forge-label">CURRENT WEATHER</span>
            <select
              className="forge-input"
              value={campaign.clock.weather}
              onChange={(e) => onSetWeather(e.target.value)}
            >
              <option value="Clear Skies">Clear Skies</option>
              <option value="Overcast & Wind">Overcast &amp; Wind</option>
              <option value="Heavy Rain (Lightly Obscured)">Heavy Rain (Lightly Obscured)</option>
              <option value="Dense Fog (Heavily Obscured)">Dense Fog (Heavily Obscured)</option>
              <option value="Thunderstorm">Thunderstorm</option>
              <option value="Blizzard / Extreme Cold">Blizzard / Extreme Cold</option>
            </select>
          </label>
          <div className="pill-row">
            <button type="button" className="btn" onClick={() => onAdvanceClock(1)}>+1 Min (10 rnds)</button>
            <button type="button" className="btn" onClick={() => onAdvanceClock(10)}>+10 Min (Dungeon Turn)</button>
            <button type="button" className="btn btn-primary" onClick={() => onAdvanceClock(60)}>+1 Hr (Short Rest)</button>
            <button type="button" className="btn btn-primary" onClick={() => onAdvanceClock(480)}>+8 Hr (Long Rest)</button>
            <button type="button" className="btn" onClick={() => onAdvanceClock(1440)}>+1 Day</button>
          </div>
        </div>

        <div className="card forge-stack">
          <div className="forge-section-label">TORCH, LIGHT &amp; SPELL TIMERS</div>
          <div className="pill-row">
            <button type="button" className="btn" onClick={() => onAddTimer('Torch', 60)}>+ Torch (60m)</button>
            <button type="button" className="btn" onClick={() => onAddTimer('Oil Lantern', 360)}>+ Lantern (6h)</button>
            <button type="button" className="btn" onClick={() => onAddTimer('Pass without Trace', 60)}>+ Pass w/o Trace (1h)</button>
            <button type="button" className="btn" onClick={() => onAddTimer('Mage Armor', 480)}>+ Mage Armor (8h)</button>
          </div>
          <div className="forge-row">
            <input
              aria-label="Custom timer name"
              type="text"
              className="forge-input flex-1"
              value={timerLabel}
              onChange={(e) => setTimerLabel(e.target.value)}
              placeholder="Timer name (e.g. Potion Effect)"
            />
            <input
              aria-label="Timer minutes"
              type="number"
              min={1}
              className="forge-input tabular dm-hub__input-7"
              value={timerMins}
              onChange={(e) => setTimerMins(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onAddTimer(timerLabel, Number.parseInt(timerMins, 10) || 10);
                setTimerLabel('');
              }}
            >
              +Add
            </button>
          </div>
          {campaign.clock.activeTimers.length === 0 ? (
            <div className="forge-muted">No active timers.</div>
          ) : (
            campaign.clock.activeTimers.map((t) => (
              <div key={t.id} className="forge-list-row">
                <span>{t.label}</span>
                <span className="tabular forge-muted">{t.remainingMinutes} min left</span>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="card forge-stack">
        <div className="forge-row-between wrap">
          <div className="forge-section-label">DOWNTIME, CRAFTING &amp; BASTIONS</div>
          <div className="forge-row wrap gap-2">
            <button
              type="button"
              className="btn"
              onClick={() => {
                const ev = rollBastionEvent();
                setLastBastionEvent(ev);
                onLogBastionEvent?.(`Bastion Event (d100: ${ev.roll}) — ${ev.name}: ${ev.summary}`);
              }}
            >
              Roll Bastion Event (d100)
            </button>
            {onAdvanceDowntime && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onAdvanceDowntime(1)}
              >
                +1 Day Progress
              </button>
            )}
          </div>
        </div>
        {lastBastionEvent && (
          <div className="subpanel forge-row-between wrap gap-2 text-sm" role="status">
            <span>
              <strong className="tabular">d100: {lastBastionEvent.roll}</strong> —{' '}
              <strong>{lastBastionEvent.name}</strong>: {lastBastionEvent.summary}
            </span>
            <button type="button" className="btn btn-sm" onClick={() => setLastBastionEvent(null)}>
              Clear
            </button>
          </div>
        )}

        {onUpsertDowntime && (
          <div className="forge-row wrap">
            <input
              aria-label="Downtime owner"
              type="text"
              className="forge-input dm-hub__input-2"
              placeholder="PC or Bastion (e.g. Seraphina)"
              value={dtOwner}
              onChange={(e) => setDtOwner(e.target.value)}
            />
            <input
              aria-label="Downtime project title"
              type="text"
              className="forge-input dm-hub__input-8"
              placeholder="Project (e.g. Scribe Spell Scroll)"
              value={dtTitle}
              onChange={(e) => setDtTitle(e.target.value)}
            />
            <select
              aria-label="Downtime project kind"
              className="forge-input dm-hub__input-9"
              value={dtKind}
              onChange={(e) => {
                const next = e.target.value as DowntimeProject['kind'];
                setDtKind(next);
                if (!dtDaysEdited) setDtDays(next === 'bastion' ? '7' : '5');
              }}
            >
              <option value="craft">Craft</option>
              <option value="scribe">Scribe</option>
              <option value="train">Train</option>
              <option value="bastion">Bastion</option>
            </select>
            {dtKind === 'bastion' && (
              <select
                aria-label="2024 Bastion order"
                className="forge-input dm-hub__input-9"
                value={dtBastionOrder}
                onChange={(e) => setDtBastionOrder(e.target.value as BastionOrder)}
              >
                {BASTION_ORDERS.map((order) => (
                  <option key={order} value={order}>
                    {order.charAt(0).toUpperCase() + order.slice(1)}
                  </option>
                ))}
              </select>
            )}
            <input
              aria-label="Downtime total days"
              type="number"
              min={1}
              className="forge-input tabular dm-hub__input-7"
              value={dtDays}
              onChange={(e) => {
                setDtDays(e.target.value);
                setDtDaysEdited(true);
              }}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (!dtTitle.trim()) return;
                onUpsertDowntime({
                  id: `dt-${Date.now().toString(36)}`,
                  ownerName: dtOwner.trim() || activeCharacterName,
                  title: dtTitle.trim(),
                  kind: dtKind,
                  ...(dtKind === 'bastion' ? { bastionOrder: dtBastionOrder } : {}),
                  daysDone: 0,
                  daysTotal: Math.max(1, Number.parseInt(dtDays, 10) || (dtKind === 'bastion' ? 7 : 5)),
                });
                setDtTitle('');
                setDtDaysEdited(false);
              }}
            >
              + Add Project
            </button>
          </div>
        )}

        {(campaign.downtimeProjects ?? []).length === 0 ? (
          <div className="forge-muted">
            No active downtime or bastion projects. Projects also advance automatically whenever the World Clock crosses midnight.
          </div>
        ) : (
          <div className="forge-stack">
            {(campaign.downtimeProjects ?? []).map((proj) => {
              const pct = Math.min(100, Math.round((proj.daysDone / Math.max(1, proj.daysTotal)) * 100));
              const complete = proj.daysDone >= proj.daysTotal;
              return (
                <div key={proj.id} className="subpanel forge-row-between dm-hub__subpanel-2">
                  <div>
                    <div className="dm-hub__div-2">
                      {proj.title}{' '}
                      <span className="badge">{proj.kind.toUpperCase()}</span>{' '}
                      {proj.bastionOrder && (
                        <span className="badge">{proj.bastionOrder.toUpperCase()}</span>
                      )}{' '}
                      {complete && (
                        <span className="badge dm-hub__badge">
                          COMPLETE
                        </span>
                      )}
                    </div>
                    <div className="forge-muted text-sm">
                      Owner: {proj.ownerName} • {proj.daysDone} / {proj.daysTotal} days ({pct}%)
                    </div>
                  </div>
                  {onDeleteDowntime && (
                    <button type="button" className="btn" onClick={() => onDeleteDowntime(proj.id)}>
                      Remove
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {onUpdateBastion && (
        <div className="card forge-stack">
          <div className="forge-row-between wrap gap-2">
            <div className="forge-section-label mb-0">2024 BASTION STRONGHOLD MANAGER</div>
            <div className="forge-row wrap gap-2">
              <span className="badge tabular">
                Special Facilities: {specialCount} / {specialLimit}
              </span>
              <span className="badge tabular">Defenders: {bastion.defenders}</span>
              <span className="badge tabular">BP: {bastion.bastionPoints}</span>
            </div>
          </div>
          <div className="forge-row wrap gap-2">
            <input
              aria-label="Bastion name"
              type="text"
              className="forge-input flex-1"
              value={bastion.name}
              onChange={(e) => onUpdateBastion((b) => ({ ...b, name: e.target.value }))}
              placeholder="Bastion name"
            />
            <label className="forge-row gap-1">
              <span className="forge-label">LVL</span>
              <input
                aria-label="Bastion owner level"
                type="number"
                min={1}
                max={20}
                className="forge-input tabular dm-hub__input-7"
                value={bastion.level}
                onChange={(e) =>
                  onUpdateBastion((b) => ({
                    ...b,
                    level: Math.max(1, Math.min(20, Number.parseInt(e.target.value, 10) || 5)),
                  }))
                }
              />
            </label>
            <div className="forge-row gap-1">
              <button
                type="button"
                className="btn"
                onClick={() => onUpdateBastion((b) => ({ ...b, defenders: Math.max(0, b.defenders - 1) }))}
              >
                -1 Def
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => onUpdateBastion((b) => ({ ...b, defenders: b.defenders + 1 }))}
              >
                +1 Def
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => onUpdateBastion((b) => ({ ...b, bastionPoints: Math.max(0, b.bastionPoints - 1) }))}
              >
                -1 BP
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onUpdateBastion((b) => ({ ...b, bastionPoints: b.bastionPoints + 1 }))}
              >
                +1 BP
              </button>
            </div>
          </div>
          <div className="forge-row wrap gap-2">
            <input
              aria-label="Facility name"
              type="text"
              className="forge-input flex-1"
              placeholder="Facility (e.g. Arcane Study, Smithy, Barrack)"
              value={facName}
              onChange={(e) => setFacName(e.target.value)}
            />
            <select
              aria-label="Facility kind"
              className="forge-input dm-hub__input-9"
              value={facKind}
              onChange={(e) => setFacKind(e.target.value as BastionFacility['kind'])}
            >
              <option value="special">Special</option>
              <option value="basic">Basic</option>
            </select>
            <select
              aria-label="Facility size"
              className="forge-input dm-hub__input-9"
              value={facSize}
              onChange={(e) => setFacSize(e.target.value as BastionFacility['size'])}
            >
              <option value="cramped">Cramped</option>
              <option value="roomy">Roomy</option>
              <option value="vast">Vast</option>
            </select>
            {facKind === 'special' && (
              <select
                aria-label="Facility order"
                className="forge-input dm-hub__input-9"
                value={facOrder}
                onChange={(e) => setFacOrder(e.target.value as BastionOrder)}
              >
                {BASTION_ORDERS.map((o) => (
                  <option key={o} value={o}>
                    {o.charAt(0).toUpperCase() + o.slice(1)}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (!facName.trim()) return;
                const next: BastionFacility = {
                  id: `fac-${Date.now().toString(36)}`,
                  name: facName.trim(),
                  kind: facKind,
                  size: facSize,
                  ...(facKind === 'special' ? { order: facOrder } : {}),
                };
                onUpdateBastion((b) => ({ ...b, facilities: [...b.facilities, next] }));
                setFacName('');
              }}
            >
              + Add Facility
            </button>
          </div>
          {bastion.facilities.length === 0 ? (
            <div className="forge-muted text-sm">
              No facilities added yet. At level {bastion.level}, a 2024 Bastion supports up to {specialLimit} Special Facilities.
            </div>
          ) : (
            <div className="forge-stack">
              {bastion.facilities.map((fac) => (
                <div key={fac.id} className="subpanel forge-row-between wrap gap-2">
                  <div>
                    <strong>{fac.name}</strong>{' '}
                    <span className="badge">{fac.kind.toUpperCase()}</span>{' '}
                    <span className="badge">{fac.size.toUpperCase()}</span>{' '}
                    {fac.order && <span className="badge">{fac.order.toUpperCase()}</span>}
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      onUpdateBastion((b) => ({
                        ...b,
                        facilities: b.facilities.filter((f) => f.id !== fac.id),
                      }))
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
