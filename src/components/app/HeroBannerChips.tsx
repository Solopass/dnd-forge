import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_HERO_ITEMS,
  HERO_ITEM_IDS,
  HERO_ITEM_LABELS,
  getHeroItems,
  moveHeroItem,
  setHeroItems,
  toggleHeroItem,
} from '../../engine/column-layout';
import { concentrationOf } from '../../engine/combat-machine';
import type { HeroItemId } from '../../types/column-layout';
import type { AppSectionProps } from './types';

function formatGoldSummary(currency: { cp: number; sp: number; ep: number; gp: number; pp: number } | undefined): string {
  if (!currency) return '0 gp';
  const totalGp = currency.pp * 10 + currency.gp + currency.ep * 0.5 + currency.sp * 0.1 + currency.cp * 0.01;
  return `${Number.isInteger(totalGp) ? totalGp : totalGp.toFixed(1)} gp`;
}

export function HeroBannerChips({ store, ui }: AppSectionProps) {
  const { setBuilderOpen, setGearOpen, showClassicCombat, setShowClassicCombat, columns } = ui;
  const [menuOpen, setMenuOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);

  const items = getHeroItems(columns.config);
  const sheet = store.resolvedSheet;
  const raw = store.rawChar;
  const conc = concentrationOf(store.encounter, raw.id, raw.conditions);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const applyUpdate = (fn: (cfg: typeof columns.config) => typeof columns.config) => {
    if (columns.editing) {
      columns.update(fn);
    } else {
      columns.updateSaved(fn);
    }
  };

  const renderChip = (id: HeroItemId) => {
    switch (id) {
      case 'hp': {
        const temp = raw.hp.temp ?? 0;
        const pct = raw.hp.max > 0 ? raw.hp.current / raw.hp.max : 1;
        const tone = pct <= 0.25 ? 'hero-chip--danger' : pct <= 0.5 ? 'hero-chip--warn' : '';
        return (
          <span key={id} className={`hero-chip tabular ${tone}`} title="Hit Points (current / max)">
            <span className="hero-chip__label">HP</span>
            <strong className="hero-chip__val">
              {raw.hp.current}/{raw.hp.max}
            </strong>
            {temp > 0 && <span className="hero-chip__extra">+{temp}</span>}
          </span>
        );
      }
      case 'ac':
        return (
          <span key={id} className="hero-chip tabular" title="Armor Class">
            <span className="hero-chip__label">AC</span>
            <strong className="hero-chip__val">{sheet.ac.final}</strong>
          </span>
        );
      case 'prof':
        return (
          <span key={id} className="hero-chip tabular" title="Proficiency Bonus">
            <span className="hero-chip__label">PROF</span>
            <strong className="hero-chip__val">+{sheet.proficiencyBonus.final}</strong>
          </span>
        );
      case 'speed': {
        const fly = raw.speeds?.fly;
        const swim = raw.speeds?.swim;
        const extra = [fly ? `fly ${fly}` : '', swim ? `swim ${swim}` : ''].filter(Boolean).join(', ');
        return (
          <span key={id} className="hero-chip tabular" title={extra ? `Speed: ${sheet.speed.final} ft (${extra})` : 'Walking speed'}>
            <span className="hero-chip__label">SPD</span>
            <strong className="hero-chip__val">{sheet.speed.final} ft</strong>
            {extra && <span className="hero-chip__extra">{extra}</span>}
          </span>
        );
      }
      case 'passive':
        return (
          <span key={id} className="hero-chip tabular" title="Passive Perception">
            <span className="hero-chip__label">PP</span>
            <strong className="hero-chip__val">{sheet.passivePerception}</strong>
          </span>
        );
      case 'inspiration':
        return (
          <button
            key={id}
            type="button"
            className={`hero-chip hero-chip--btn ${raw.inspiration ? 'hero-chip--gold' : ''}`}
            aria-pressed={Boolean(raw.inspiration)}
            title="Toggle Heroic Inspiration"
            onClick={store.toggleInspiration}
          >
            <span aria-hidden="true">{raw.inspiration ? '★' : '☆'}</span>
            <span>Insp</span>
          </button>
        );
      case 'conditions':
        if (raw.conditions.length === 0) return null;
        return (
          <span key={id} className="hero-chip hero-chip--warn" title={`Active conditions: ${raw.conditions.join(', ')}`}>
            <span className="hero-chip__label">COND</span>
            <strong className="hero-chip__val">
              {raw.conditions.length === 1 ? raw.conditions[0] : `${raw.conditions.length} active`}
            </strong>
          </span>
        );
      case 'concentration':
        if (!conc) return null;
        return (
          <button
            key={id}
            type="button"
            className="hero-chip hero-chip--btn hero-chip--conc"
            title={`Concentrating on ${conc.spellName}. Click to drop concentration.`}
            onClick={() => store.dropConcentration(raw.id)}
          >
            <span className="hero-chip__label">CONC</span>
            <strong className="hero-chip__val">{conc.spellName}</strong>
          </button>
        );
      case 'exhaustion':
        if (raw.exhaustion <= 0) return null;
        return (
          <span key={id} className="hero-chip hero-chip--danger tabular" title={`Exhaustion level ${raw.exhaustion}`}>
            <span className="hero-chip__label">EXH</span>
            <strong className="hero-chip__val">{raw.exhaustion}</strong>
          </span>
        );
      case 'xp':
        return (
          <span key={id} className="hero-chip tabular" title="Experience points">
            <span className="hero-chip__label">XP</span>
            <strong className="hero-chip__val">{(raw.xp ?? 0).toLocaleString()}</strong>
          </span>
        );
      case 'currency':
        return (
          <button
            key={id}
            type="button"
            className="hero-chip hero-chip--btn tabular"
            title="Total coin value in gold pieces. Click to open Gear & Spells."
            onClick={() => setGearOpen(true)}
          >
            <span className="hero-chip__label">GOLD</span>
            <strong className="hero-chip__val">{formatGoldSummary(raw.currency)}</strong>
          </button>
        );
      case 'builder':
        return (
          <button key={id} type="button" className="btn btn-hero-builder" onClick={() => setBuilderOpen(true)}>
            Build / Stats
          </button>
        );
      case 'attunement':
        return (
          <button
            key={id}
            type="button"
            className="btn btn-hero-attune"
            onClick={() => setGearOpen(true)}
            title="Gear & Spells: equipment, spells and attunement (attuned items out of 3)"
          >
            Attuned {sheet.attunementCount}/3
          </button>
        );
      case 'combatRail':
        return (
          <button
            key={id}
            type="button"
            className={`pill btn-hero-rail ${showClassicCombat ? 'active' : ''}`}
            aria-pressed={showClassicCombat}
            onClick={() => setShowClassicCombat((v) => !v)}
          >
            Combat Rail {showClassicCombat ? 'ON' : 'OFF'}
          </button>
        );
    }
  };

  return (
    <div className="beyond-hero-actions">
      <div className="beyond-hero-chips" aria-label="Pinned character bar items">
        {items.map((id) => renderChip(id))}
      </div>
      <div className="hero-bar-menu-wrap" ref={popRef}>
        <button
          type="button"
          className={`btn hero-bar-customize-btn ${menuOpen ? 'active' : ''}`}
          aria-expanded={menuOpen}
          aria-haspopup="dialog"
          aria-label="Customize hero bar items"
          title="Add, remove, or reorder items in this bar"
          onClick={() => setMenuOpen((o) => !o)}
        >
          + Bar
        </button>
        {menuOpen && (
          <div className="hero-bar-popover" role="dialog" aria-label="Hero bar items">
            <div className="hero-bar-popover__head">
              <strong>Hero bar items</strong>
              <button
                type="button"
                className="btn hero-bar-popover__reset"
                onClick={() => applyUpdate((c) => setHeroItems(c, [...DEFAULT_HERO_ITEMS]))}
              >
                Reset
              </button>
            </div>
            <ul className="hero-bar-popover__list">
              {items.map((id, i) => (
                <li key={id} className="hero-bar-popover__row">
                  <label className="hero-bar-popover__check">
                    <input
                      type="checkbox"
                      checked
                      onChange={() => applyUpdate((c) => toggleHeroItem(c, id))}
                    />
                    <span>{HERO_ITEM_LABELS[id]}</span>
                  </label>
                  <div className="hero-bar-popover__move">
                    <button
                      type="button"
                      className="btn customize-btn"
                      disabled={i === 0}
                      aria-label={`Move ${HERO_ITEM_LABELS[id]} left`}
                      onClick={() => applyUpdate((c) => moveHeroItem(c, id, -1))}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn customize-btn"
                      disabled={i === items.length - 1}
                      aria-label={`Move ${HERO_ITEM_LABELS[id]} right`}
                      onClick={() => applyUpdate((c) => moveHeroItem(c, id, 1))}
                    >
                      ↓
                    </button>
                  </div>
                </li>
              ))}
              {HERO_ITEM_IDS.filter((id) => !items.includes(id)).map((id) => (
                <li key={id} className="hero-bar-popover__row hero-bar-popover__row--off">
                  <label className="hero-bar-popover__check">
                    <input
                      type="checkbox"
                      checked={false}
                      onChange={() => applyUpdate((c) => toggleHeroItem(c, id))}
                    />
                    <span>{HERO_ITEM_LABELS[id]}</span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="hero-bar-popover__hint">
              Conditions, Concentration &amp; Exhaustion appear automatically when active.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
