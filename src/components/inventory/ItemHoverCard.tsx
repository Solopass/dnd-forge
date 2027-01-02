import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { CompendiumEntity } from '../../types/compendium';
import { displayItemName } from '../../engine/magic-variants';
import { defaultIconForEntity } from '../../engine/icon-catalog';
import { itemInactiveNote } from '../../engine/item-notes';
import { parse5eToolsEntries } from '../../engine/tags';
import { weaponMasteryTip } from '../../engine/weapon-mastery';
import { EntityImage } from '../EntityImage';

export interface ItemHoverCardProps {
  item: CompendiumEntity;
  allItems?: CompendiumEntity[];
  anchorRect: DOMRect;
  isStale?: boolean;
  isPartyStash?: boolean;
  /** Accurate interaction hint matching the slot's real click/context-menu behavior. */
  hint?: string;
}

/** Convert 5etools tagged text into clean plain text for compact hover previews. */
function plainTextFromEntry(entry: unknown): string {
  if (typeof entry !== 'string') return '';
  return parse5eToolsEntries(entry)
    .map((seg) => (seg.kind === 'text' ? seg.value : seg.display))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function summarizeModifiers(item: CompendiumEntity): string[] {
  if (!item.modifiers?.length) return [];
  return item.modifiers.slice(0, 4).map((m) => {
    const target = m.target.replace(/\./g, ' ');
    if (m.formula) return `${target} ${m.formula}`;
    const sign = m.value >= 0 ? '+' : '';
    return `${sign}${m.value} ${target}`;
  });
}

function summarizeWeaponOrArmor(item: CompendiumEntity): string[] {
  const facts: string[] = [];
  if (item.category === 'weapon') {
    const atk = item.activities?.find((a) => a.type === 'attack' || Boolean(a.damageFormula));
    if (atk?.damageFormula) {
      facts.push(`${atk.damageFormula}${atk.damageType ? ` ${atk.damageType}` : ''}`);
    }
    if (item.weapon?.versatileDamage) {
      facts.push(`Versatile ${item.weapon.versatileDamage}`);
    }
    if (item.weapon?.range) {
      facts.push(`Range ${item.weapon.range.normal}/${item.weapon.range.long} ft.`);
    }
    if (item.weaponMastery) {
      facts.push(weaponMasteryTip(item.weaponMastery));
    }
    if (item.weapon?.properties?.length) {
      facts.push(item.weapon.properties.join(', '));
    }
  } else if (item.category === 'armor' && item.acFormula) {
    const dex =
      item.acFormula.dexCap === null
        ? ' + DEX'
        : item.acFormula.dexCap > 0
          ? ` + DEX (max ${item.acFormula.dexCap})`
          : '';
    facts.push(`AC ${item.acFormula.base}${dex}`);
  } else if (item.category === 'shield' && item.acFlatBonus) {
    facts.push(`+${item.acFlatBonus} AC`);
  }
  return facts;
}

/**
 * Floating RPG-style item tooltip rendered in a portal so it never clips
 * inside scrollable inventory containers.
 */
export function ItemHoverCard({
  item,
  allItems,
  anchorRect,
  isStale = false,
  isPartyStash = false,
  hint,
}: ItemHoverCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const pad = 12;
    const gap = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = el.getBoundingClientRect();

    let left = anchorRect.right + gap;
    if (left + rect.width > vw - pad) {
      left = anchorRect.left - rect.width - gap;
    }
    if (left < pad) {
      left = Math.max(pad, Math.min(vw - rect.width - pad, anchorRect.left));
    }

    let top = anchorRect.top;
    if (top + rect.height > vh - pad) {
      top = Math.max(pad, vh - rect.height - pad);
    }
    if (top < pad) top = pad;

    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [anchorRect, item.id, isStale, isPartyStash, hint]);

  const qty = item.quantity ?? 1;
  const totalWeight = item.weight !== undefined ? Math.round(item.weight * qty * 100) / 100 : null;
  const inactiveNote = !isPartyStash && allItems ? itemInactiveNote(item, allItems) : null;
  const gearFacts = summarizeWeaponOrArmor(item);
  const modSummary = summarizeModifiers(item);
  const description = (item.entries ?? [])
    .slice(0, 2)
    .map(plainTextFromEntry)
    .filter(Boolean)
    .join(' ');

  const resolvedHint =
    hint ??
    (isPartyStash
      ? 'Click: Claim 1 · Right-click: Actions'
      : 'Click: Inspect · Right-click: Actions');

  const card = (
    <div
      ref={cardRef}
      className="inv-hover-card"
      role="tooltip"
      data-testid="inv-hover-card"
    >
      <div className="inv-hover-card__head">
        <EntityImage
          src={item.imageUrl}
          icon={item.icon ?? defaultIconForEntity(item)}
          name={item.name}
          category={item.category}
          size="thumb"
        />
        <div className="inv-hover-card__titles">
          <div className="inv-hover-card__name">
            {displayItemName(item)}
            {item.magicBonus ? <span className="inv-hover-card__bonus"> +{item.magicBonus}</span> : null}
          </div>
          <div className="inv-hover-card__meta">
            <span>{item.category.toUpperCase()}</span>
            {item.source ? <span>• {item.source}</span> : null}
            {item.ruleset ? <span>• {item.ruleset}</span> : null}
          </div>
        </div>
      </div>

      <div className="inv-hover-card__pills">
        <span className="badge tabular">×{qty}</span>
        {totalWeight !== null && (
          <span className="badge tabular">
            {qty > 1 ? `${item.weight} lb ea · ${totalWeight} lb` : `${totalWeight} lb`}
          </span>
        )}
        {!isPartyStash && (
          <span className="badge">{item.container || 'Carried'}</span>
        )}
        {!isPartyStash && item.equipped && (
          <span className="badge inv-hover-card__badge--equipped">Equipped</span>
        )}
        {!isPartyStash && item.requiresAttunement && (
          <span className={`badge ${item.attuned ? 'inv-hover-card__badge--attuned' : ''}`}>
            {item.attuned ? 'Attuned' : 'Needs attunement'}
          </span>
        )}
        {isStale && (
          <span className="badge sheet-refresh__badge">Update available</span>
        )}
      </div>

      {gearFacts.length > 0 && (
        <div className="inv-hover-card__facts">{gearFacts.join(' • ')}</div>
      )}

      {modSummary.length > 0 && (
        <div className="inv-hover-card__mods">
          {modSummary.map((m) => (
            <span key={m} className="badge inv-hover-card__mod-badge">{m}</span>
          ))}
        </div>
      )}

      {inactiveNote && (
        <div className="item-note inv-hover-card__note" data-testid="item-inactive-note">
          {inactiveNote}
        </div>
      )}

      {description && (
        <div className="inv-hover-card__desc">{description}</div>
      )}

      <div className="inv-hover-card__hint">{resolvedHint}</div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(card, document.body) : card;
}
