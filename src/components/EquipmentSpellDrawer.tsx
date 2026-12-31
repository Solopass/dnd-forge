import { useState } from 'react';
import { RawCharacterState } from '../types/character';
import { CompendiumEntity } from '../types/compendium';
import { ModalDialog } from './ModalDialog';
import { itemInactiveNote } from '../engine/item-notes';
import { displayItemName } from '../engine/magic-variants';

interface EquipmentSpellDrawerProps {
  isOpen: boolean;
  /** Opens the Print dialog on spell cards. */
  onPrintSpellCards?: () => void;
  items: CompendiumEntity[];
  attunementCount: number;
  strScore: number;
  preparedCount: number;
  maxPrepared: number | null;
  currency?: RawCharacterState['currency'];
  notes?: RawCharacterState['notes'];
  structuredProficiencies?: RawCharacterState['structuredProficiencies'];
  details?: RawCharacterState['details'];
  onClose: () => void;
  onToggleEquipped: (id: string) => void;
  onTogglePrepared: (id: string) => void;
  onToggleAttuned: (id: string) => void;
  onUpdateQuantity: (id: string, delta: number) => void;
  onUpdateContainer?: (id: string, container: string) => void;
  onDepositToPartyStash?: (id: string) => void;
  onRemoveItem: (id: string) => void;
  onUpdateCurrency: (coin: 'cp' | 'sp' | 'ep' | 'gp' | 'pp', value: number) => void;
  onSimplifyCurrency?: () => void;
  onUpdateNotes: (patch: Partial<NonNullable<RawCharacterState['notes']>>) => void;
  onUpdateStructuredProficiencies?: (patch: Partial<NonNullable<RawCharacterState['structuredProficiencies']>>) => void;
  onUpdateDetails?: (patch: Partial<NonNullable<RawCharacterState['details']>>) => void;
  /** Opens the Homebrew Builder (the "+ Create Homebrew" tab is a link to it). */
  onOpenHomebrewBuilder: () => void;
}

const COINS = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;

export function EquipmentSpellDrawer({
  isOpen,
  items,
  attunementCount,
  strScore: _strScore,
  preparedCount,
  maxPrepared,
  currency,
  notes,
  structuredProficiencies,
  details,
  onClose,
  onToggleEquipped,
  onTogglePrepared,
  onToggleAttuned,
  onUpdateQuantity,
  onUpdateContainer,
  onDepositToPartyStash,
  onRemoveItem,
  onUpdateCurrency,
  onSimplifyCurrency,
  onUpdateNotes,
  onUpdateStructuredProficiencies,
  onUpdateDetails,
  onOpenHomebrewBuilder,
  onPrintSpellCards,
}: EquipmentSpellDrawerProps) {
  const [tab, setTab] = useState<'gear' | 'notes' | 'homebrew'>('gear');

  const coins = currency ?? { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  const totalGpValue =
    coins.pp * 10 + coins.gp + coins.ep * 0.5 + coins.sp * 0.1 + coins.cp * 0.01;

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={
        <>
          Equipment (<span className="tabular">{attunementCount}/3</span> Attuned), Notes &amp; Homebrew
        </>
      }
    >
      <div className="pill-row" style={{ marginBottom: 10 }}>
        <button
          type="button"
          className={`pill ${tab === 'gear' ? 'active' : ''}`}
          onClick={() => setTab('gear')}
        >
          Gear &amp; Spells ({items.length})
        </button>
        <button
          type="button"
          className={`pill ${tab === 'notes' ? 'active' : ''}`}
          onClick={() => setTab('notes')}
        >
          Currency &amp; Notes
        </button>
        <button
          type="button"
          className={`pill ${tab === 'homebrew' ? 'active' : ''}`}
          onClick={() => setTab('homebrew')}
        >
          + Create Homebrew
        </button>
      </div>

      {tab === 'gear' && (
        <div className="forge-stack">
          {onPrintSpellCards && (
            <div>
              <button type="button" className="btn" onClick={onPrintSpellCards}>
                Print spell cards
              </button>
            </div>
          )}
          <div className="forge-row-between forge-muted tabular text-sm wrap gap-2">
            {maxPrepared !== null && (
              <span style={{ color: preparedCount > maxPrepared ? 'var(--accent-amber)' : 'var(--text-secondary)' }}>
                Prepared Spells: <strong>{preparedCount}</strong> / {maxPrepared}
              </span>
            )}
            <span>
              Purse: <strong>{totalGpValue.toFixed(2)} gp</strong>
            </span>
          </div>

          {items.map((item) => {
            const isPhysical =
              item.category === 'armor' ||
              item.category === 'shield' ||
              item.category === 'weapon' ||
              item.category === 'gear';
            return (
              <div key={item.id} className="forge-list-row">
                <div>
                  <strong>{displayItemName(item)}</strong>{' '}
                  <span className="forge-muted text-sm">
                    ({item.category.toUpperCase()})
                    {item.container ? ` • [${item.container}]` : ''}
                  </span>
                  {itemInactiveNote(item, items) && (
                    <div className="item-note" data-testid="item-inactive-note">{itemInactiveNote(item, items)}</div>
                  )}
                </div>

                <div className="pill-row" style={{ alignItems: 'center' }}>
                  {isPhysical && onUpdateContainer && (
                    <select
                      aria-label={`${item.name} container`}
                      className="forge-input"
                      style={{ padding: '2px 4px', fontSize: 10, width: 92 }}
                      value={item.container ?? ''}
                      onChange={(e) => onUpdateContainer(item.id, e.target.value)}
                    >
                      <option value="">Carried</option>
                      <option value="Backpack">Backpack</option>
                      <option value="Bag of Holding">Bag of Holding</option>
                      <option value="Pouch">Pouch</option>
                    </select>
                  )}
                  {isPhysical && onDepositToPartyStash && (
                    <button
                      type="button"
                      className="btn"
                      style={{ fontSize: 10, padding: '2px 6px' }}
                      title="Move 1 to Party Shared Inventory"
                      onClick={() => onDepositToPartyStash(item.id)}
                    >
                      → Party
                    </button>
                  )}
                  {isPhysical && (
                    <div className="forge-row">
                      <button
                        type="button"
                        className="btn"
                        aria-label={`Decrease ${item.name} quantity`}
                        onClick={() => onUpdateQuantity(item.id, -1)}
                      >
                        -
                      </button>
                      <span className="tabular" style={{ minWidth: 22, textAlign: 'center', fontSize: 11 }}>
                        ×{item.quantity ?? 1}
                      </span>
                      <button
                        type="button"
                        className="btn"
                        aria-label={`Increase ${item.name} quantity`}
                        onClick={() => onUpdateQuantity(item.id, 1)}
                      >
                        +
                      </button>
                    </div>
                  )}

                  {isPhysical && (
                    <button
                      type="button"
                      className={`pill ${item.equipped ? 'active' : ''}`}
                      onClick={() => onToggleEquipped(item.id)}
                    >
                      {item.equipped ? 'Unequip' : 'Equip'}
                    </button>
                  )}

                  {item.category === 'spell' && (item.spellLevel ?? 0) > 0 && (
                    item.alwaysPrepared ? (
                      <span className="pill active" title="Always prepared (does not count toward class limits)">
                        Always Prepared
                      </span>
                    ) : item.excludeFromSpellLimits ? (
                      <span className="pill active" title="Granted by gear, a weapon, or another non-class source (does not count toward class limits)">
                        From gear / free
                      </span>
                    ) : (
                      <button
                        type="button"
                        className={`pill ${item.prepared !== false ? 'active' : ''}`}
                        onClick={() => onTogglePrepared(item.id)}
                      >
                        {item.prepared !== false ? 'Prepared' : 'Unprepared'}
                      </button>
                    )
                  )}

                  {item.requiresAttunement && (
                    <button
                      type="button"
                      className={`pill ${item.attuned ? 'active' : ''}`}
                      onClick={() => onToggleAttuned(item.id)}
                    >
                      {item.attuned ? 'Attuned' : 'Unattuned'}
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn-danger"
                    title="Remove from sheet"
                    aria-label={`Remove ${item.name}`}
                    onClick={() => onRemoveItem(item.id)}
                  >
                    ×
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'notes' && (
        <div className="forge-stack">
          <div className="card forge-stack">
            <div className="forge-row-between wrap gap-2">
              <span className="forge-section-label mb-0">
                CURRENCY
              </span>
              <div className="forge-row gap-2">
                <span className="tabular forge-muted">
                  Total Value: <strong>{totalGpValue.toFixed(2)} GP</strong>
                </span>
                {onSimplifyCurrency && (
                  <button type="button" className="btn" onClick={onSimplifyCurrency}>
                    Simplify Coins
                  </button>
                )}
              </div>
            </div>
            <div className="forge-ability-grid-6">
              {COINS.map((coin) => (
                <label key={coin} className="forge-field">
                  <span className="forge-label">{coin.toUpperCase()}</span>
                  <input
                    type="number"
                    min={0}
                    value={coins[coin]}
                    onChange={(e) => {
                      const parsed = Number.parseInt(e.target.value, 10);
                      onUpdateCurrency(coin, Number.isFinite(parsed) ? Math.max(0, parsed) : 0);
                    }}
                    className="forge-input tabular"
                  />
                </label>
              ))}
            </div>
          </div>

          {onUpdateStructuredProficiencies && (
            <div className="card forge-stack">
              <div className="forge-section-label">STRUCTURED PROFICIENCIES &amp; LANGUAGES</div>
              {(
                [
                  ['armor', 'Armor (comma-separated)', 'Light, Medium, Shields'],
                  ['weapons', 'Weapons (comma-separated)', 'Simple, Martial, Longsword'],
                  ['tools', 'Tools (comma-separated)', "Thieves' Tools, Smith's Tools"],
                  ['languages', 'Languages (comma-separated)', 'Common, Elvish, Draconic'],
                ] as const
              ).map(([field, label, placeholder]) => (
                <label key={field} className="forge-field">
                  <span className="forge-label">{label}</span>
                  <input
                    type="text"
                    className="forge-input"
                    value={(structuredProficiencies?.[field] ?? []).join(', ')}
                    placeholder={placeholder}
                    onChange={(e) =>
                      onUpdateStructuredProficiencies({
                        [field]: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                  />
                </label>
              ))}
            </div>
          )}

          {onUpdateDetails && (
            <div className="card forge-stack">
              <div className="forge-section-label">CHARACTER DESCRIPTION &amp; TRAITS</div>
              <div className="forge-row wrap gap-2">
                {(
                  [
                    ['alignment', 'Alignment'],
                    ['size', 'Size'],
                    ['age', 'Age'],
                    ['height', 'Height'],
                    ['weight', 'Weight'],
                    ['eyes', 'Eyes'],
                    ['skin', 'Skin'],
                    ['hair', 'Hair'],
                  ] as const
                ).map(([field, label]) => (
                  <label key={field} className="forge-field" style={{ flex: '1 1 110px' }}>
                    <span className="forge-label">{label}</span>
                    <input
                      type="text"
                      className="forge-input"
                      value={details?.[field] ?? ''}
                      onChange={(e) => onUpdateDetails({ [field]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              {(
                [
                  ['traits', 'Personality Traits'],
                  ['ideals', 'Ideals'],
                  ['bonds', 'Bonds'],
                  ['flaws', 'Flaws'],
                  ['allies', 'Allies & Organizations'],
                  ['backstory', 'Backstory'],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="forge-field">
                  <span className="forge-label">{label}</span>
                  <textarea
                    rows={field === 'backstory' ? 3 : 2}
                    className="forge-input"
                    value={details?.[field] ?? ''}
                    onChange={(e) => onUpdateDetails({ [field]: e.target.value })}
                  />
                </label>
              ))}
            </div>
          )}

          <div className="card forge-stack">
            <label className="forge-field">
              <span className="forge-label">PROFICIENCIES &amp; LANGUAGES</span>
              <textarea
                rows={2}
                className="forge-input"
                value={notes?.proficiencies ?? ''}
                onChange={(e) => onUpdateNotes({ proficiencies: e.target.value })}
                placeholder="Common, Elvish, Thieves' Tools, Martial Weapons..."
              />
            </label>
            <label className="forge-field">
              <span className="forge-label">CHARACTER BIO &amp; TRAITS</span>
              <textarea
                rows={3}
                className="forge-input"
                value={notes?.bio ?? ''}
                onChange={(e) => onUpdateNotes({ bio: e.target.value })}
                placeholder="Appearance, ideals, bonds, flaws..."
              />
            </label>
            <label className="forge-field">
              <span className="forge-label">CAMPAIGN &amp; SESSION NOTES</span>
              <textarea
                rows={4}
                className="forge-input"
                value={notes?.campaign ?? ''}
                onChange={(e) => onUpdateNotes({ campaign: e.target.value })}
                placeholder="Quest hooks, NPCs, loot reminders..."
              />
            </label>
          </div>
        </div>
      )}

      {tab === 'homebrew' && (
        <div className="card forge-stack">
          <strong>Homebrew Builder</strong>
          <p className="forge-muted text-md">
            Build a monster, spell or item with forms, see it as you go, and save it to the compendium. It also opens from More &gt; Homebrew Builder.
          </p>
          <div>
            <button type="button" className="btn btn-primary" onClick={onOpenHomebrewBuilder}>
              Open Homebrew Builder
            </button>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
