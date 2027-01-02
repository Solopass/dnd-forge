import { exhaustionD20Penalty } from '../../engine/edition-rules';
import { spellDcBreakdowns, spellDcLabel } from '../../engine/spell-dc-label';
import { activeSpellEffectNotes } from '../../engine/spell-effects';
import { concentrationOf } from '../../engine/combat-machine';
import { findConcentrationCleanupEffects } from '../../engine/party-tools';
import { breakdownText } from '../../engine/stat-breakdown';
import { BreakdownTrigger } from '../sheet/StatBreakdown';
import { ShieldIcon } from '../Icons';
import type { AppSectionProps } from './types';
import { fileToTokenPortraitDataUrl } from '../../lib/image-upload';
import { BackupBanner } from './BackupBanner';
import { AutoDmBanner } from './AutoDmBanner';
import { HeroBannerChips } from './HeroBannerChips';
import { ClassicPassivesTicker, CompactPassivesChips, buildPassivesStripTailItems } from './ClassicPassivesTicker';
import { buildGlobalContextMenu } from './globalContextMenu';
import { getPassivesBar } from '../../engine/column-layout';
import { handleContextMenuKey, useContextMenu, useRegisterContextMenuFallback } from '../ContextMenuProvider';

export function AppBanners({ store, ui }: AppSectionProps) {
  const {
    setBuilderOpen,
    setGearOpen,
    modularMode,
    uiMode,
    showClassicCombat,
    setShowClassicCombat,
    isPlayerRole,
    charLevel,
    classSummary,
    columns,
  } = ui;
  const contextMenu = useContextMenu();
  const stripMode = columns.config.strip;
  const passivesBar = getPassivesBar(columns.config);
  const passivesMenuLabel = 'Passives bar settings';
  const showClassicStrip = isPlayerRole && !modularMode && uiMode === 'classic' && stripMode !== 'hidden';
  const buildPassivesMenu = () => [
    { key: 'g-passives', group: passivesMenuLabel },
    ...buildPassivesStripTailItems(ui),
  ];
  const globalMenu = buildGlobalContextMenu(store, ui);
  useRegisterContextMenuFallback(globalMenu.label, () => buildGlobalContextMenu(store, ui).items, true);
  // the alert is for players, and it goes away once my own token has an initiative in this fight
  const myId = store.claimedTokenId ?? store.rawChar.id;
  const myCombatant = store.encounter.combatants.find((c) => c.id === myId);
  const myInitiativeRolled = Boolean(
    store.encounter.initiativeRolled &&
      myCombatant &&
      typeof myCombatant.initiative === 'number' &&
      Number.isFinite(myCombatant.initiative)
  );
  return (
    <>
      <BackupBanner store={store} />
      <AutoDmBanner store={store} />

      {isPlayerRole && !modularMode && uiMode === 'classic' && stripMode === 'hidden' && (
        <div className="beyond-tools-bar" aria-label="Sheet tools">
          <span className="forge-muted text-sm">{classSummary} • Level {charLevel}</span>
          <div className="forge-row wrap">
            <button type="button" className="btn" onClick={() => setBuilderOpen(true)}>
              Build / Stats
            </button>
            <button type="button" className="btn" onClick={() => setGearOpen(true)} title="Gear & Spells: equipment, spells and attunement (attuned items out of 3)">
              Attuned {store.resolvedSheet.attunementCount}/3
            </button>
            <button
              type="button"
              className={`pill ${showClassicCombat ? 'active' : ''}`}
              aria-pressed={showClassicCombat}
              onClick={() => setShowClassicCombat((v) => !v)}
            >
              Combat Rail {showClassicCombat ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      )}

      {isPlayerRole && !modularMode && uiMode === 'classic' && stripMode !== 'hidden' && passivesBar === 'ticker' && (
        <ClassicPassivesTicker store={store} ui={ui} variant="ticker" />
      )}

      {showClassicStrip && (
        <div
          className="beyond-hero-banner"
          onContextMenu={(e) => contextMenu.openFromEvent(e, passivesMenuLabel, buildPassivesMenu())}
          onKeyDown={(e) => handleContextMenuKey(e, contextMenu, passivesMenuLabel, buildPassivesMenu)}
        >
          <div className="beyond-hero-identity">
            <label
              className="beyond-crest beyond-crest--clickable"
              title="Click to upload character avatar"
            >
              {store.rawChar.avatarUrl ? (
                <img
                  src={store.rawChar.avatarUrl}
                  alt={store.rawChar.name}
                  className="beyond-crest-img"
                />
              ) : (
                store.rawChar.name.slice(0, 2).toUpperCase()
              )}
              <input
                type="file"
                accept="image/*"
                className="is-hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  void fileToTokenPortraitDataUrl(file).then(
                    (url) => store.setCharacterAvatar(url),
                    () => undefined
                  );
                  e.target.value = '';
                }}
              />
            </label>
            <div>
              <div className="beyond-hero-name">
                {store.rawChar.name}
              </div>
              <div className="forge-muted text-sm">
                {store.rawChar.species} • {classSummary} • Level {charLevel}
              </div>
            </div>
          </div>
          <HeroBannerChips store={store} ui={ui} />
        </div>
      )}

      {showClassicStrip && (
        <div
          className="beyond-ability-bar"
          aria-label="Ability scores and combat vitals"
          onContextMenu={(e) => contextMenu.openFromEvent(e, passivesMenuLabel, buildPassivesMenu())}
          onKeyDown={(e) => handleContextMenuKey(e, contextMenu, passivesMenuLabel, buildPassivesMenu)}
        >
          <div className="beyond-ability-strip">
            {(['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).map((key) => {
              const ab = store.resolvedSheet.abilities[key];
              // same number as the Abilities block: the 2024 exhaustion penalty counts in ability checks
              const checkMod = ab.modifier + exhaustionD20Penalty(store.resolvedSheet.exhaustion, store.resolvedSheet.ruleset);
              const modSign = checkMod >= 0 ? '+' : '';
              const saveSign = ab.save.final >= 0 ? '+' : '';
              const isSaveProf = ab.save.modifiers.some((m) => m.id.startsWith('save-prof-'));
              return (
                <div
                  key={key}
                  data-ability={key}
                  className={`ability-tile ${isSaveProf ? 'ability-tile--prof' : ''}`}
                >
                  <div className="ability-tile-head">
                    <strong className="ability-tile-label">{key}</strong>
                    <BreakdownTrigger
                      breakdown={store.resolvedSheet.breakdowns[`ability.${key}`]}
                      className="tabular ability-tile-score bd-pin"
                      ariaLabel={`${key.toUpperCase()} score ${ab.score.final}${store.resolvedSheet.breakdowns[`ability.${key}`] ? `. ${breakdownText(store.resolvedSheet.breakdowns[`ability.${key}`]!)}` : ''}`}
                    >
                      {ab.score.final}
                    </BreakdownTrigger>
                  </div>
                  <BreakdownTrigger breakdown={store.resolvedSheet.breakdowns[`check.${key}`]} pin={false}>
                    <button
                      type="button"
                      className="ability-tile-mod ability-tile-mod-btn tabular"
                      title={`Roll ${key.toUpperCase()} check`}
                      onClick={() => store.rollCheck({ label: `${key.toUpperCase()} Check`, modifier: checkMod, kind: 'ability', ability: key })}
                    >
                      {modSign}{checkMod}
                    </button>
                  </BreakdownTrigger>
                  <BreakdownTrigger breakdown={store.resolvedSheet.breakdowns[`save.${key}`]} pin={false}>
                    <button
                      type="button"
                      className={`tabular ability-tile-save-btn ${isSaveProf ? 'is-prof' : ''}`}
                      title={`Roll ${key.toUpperCase()} saving throw${isSaveProf ? ' (proficient)' : ''}`}
                      onClick={() => store.rollCheck({ label: `${key.toUpperCase()} Save`, modifier: ab.save.final, kind: 'save', ability: key })}
                    >
                      <span className="ability-tile-save-tag">{isSaveProf ? '★' : 'Sv'}</span>
                      <span>{saveSign}{ab.save.final}</span>
                    </button>
                  </BreakdownTrigger>
                </div>
              );
            })}
          </div>
          <div className="beyond-combat-strip">
            <BreakdownTrigger as="div" breakdown={store.resolvedSheet.breakdowns.ac} className="beyond-stat-box beyond-stat-shield beyond-stat--ac">
              <span className="stat-tile-label beyond-stat-label-row">
                <ShieldIcon size={11} /> AC
              </span>
              <span className="stat-tile-val tabular">{store.resolvedSheet.ac.final}</span>
              {activeSpellEffectNotes(store.rawChar.items).map((n) => (
                <span key={n} className="ac-effect-note" data-ac-effect={n}>{n}</span>
              ))}
            </BreakdownTrigger>
            <BreakdownTrigger breakdown={store.resolvedSheet.breakdowns.initiative} pin={false}>
              <button type="button" className="beyond-stat-box clickable beyond-stat--init" onClick={store.rollCharacterInitiative} title="Roll Initiative">
                <span className="stat-tile-label">INIT</span>
                <span className="stat-tile-val tabular">
                  {store.resolvedSheet.initiative.final >= 0 ? `+${store.resolvedSheet.initiative.final}` : store.resolvedSheet.initiative.final}
                </span>
              </button>
            </BreakdownTrigger>
            <BreakdownTrigger as="div" className="beyond-stat-box beyond-stat--speed" breakdown={store.resolvedSheet.breakdowns.speed}>
              <span className="stat-tile-label">SPEED</span>
              <span className="stat-tile-val tabular">{store.resolvedSheet.speed.final} ft</span>
            </BreakdownTrigger>
            <BreakdownTrigger
              as="div"
              className="beyond-stat-box beyond-stat--spell"
              breakdown={store.resolvedSheet.spellcasting.primaryAbility ? spellDcBreakdowns(store.resolvedSheet) : store.resolvedSheet.breakdowns.prof}
            >
              <span className="stat-tile-label">
                {store.resolvedSheet.spellcasting.primaryAbility ? 'SPELL DC' : 'PROF'}
              </span>
              <span className="stat-tile-val tabular">
                {store.resolvedSheet.spellcasting.primaryAbility
                  ? <span title={spellDcLabel(store.resolvedSheet.spellcasting).title || undefined}>{spellDcLabel(store.resolvedSheet.spellcasting).text}</span>
                  : `+${store.resolvedSheet.proficiencyBonus.final}`}
              </span>
            </BreakdownTrigger>
            {passivesBar === 'compact' && <CompactPassivesChips store={store} ui={ui} />}
          </div>
        </div>
      )}

      {isPlayerRole && !modularMode && uiMode === 'classic' && stripMode !== 'hidden' && passivesBar === 'bar' && (
        <ClassicPassivesTicker store={store} ui={ui} variant="bar" />
      )}

      {isPlayerRole && store.initiativeAlert && !myInitiativeRolled && (
        <div
          className="subpanel forge-row-between initiative-alert-banner app-banner-strip--alert"
          role="alert"
        >
          <span>
            <strong className="initiative-alert-title">
              ⚔ ROLL INITIATIVE!
            </strong>{' '}
            {store.initiativeAlert.senderName} started{' '}
            <strong>{store.initiativeAlert.encounterName}</strong>
          </span>
          <div className="forge-row gap-2">
            <button
              type="button"
              className="btn btn-primary tabular"
              onClick={() => {
                store.rollCharacterInitiative();
                store.dismissInitiativeAlert();
              }}
            >
              Roll Initiative (
              {store.resolvedSheet.initiative.final >= 0
                ? `+${store.resolvedSheet.initiative.final}`
                : store.resolvedSheet.initiative.final}
              )
            </button>
            <button type="button" className="btn" onClick={store.dismissInitiativeAlert}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {store.pendingConcDc !== null && (
        <div
          className="subpanel forge-row-between app-banner-strip--conc"
          role="alert"
        >
          <div className="forge-row gap-3">
            <span className="badge badge--danger">
              CONCENTRATION CHECK
            </span>
            <span>
              Roll Constitution saving throw vs <strong className="tabular">DC {store.pendingConcDc}</strong>
              {(() => {
                const conc = concentrationOf(store.encounter, store.rawChar.id, store.rawChar.conditions);
                if (!conc?.spellName) return null;
                const ownEffects = store.encounter.activeEffects
                  .filter((e) => e.sourceCombatantId === store.rawChar.id && e.isConcentration)
                  .map((e) => ({ id: e.id, label: e.name, sourceSpell: e.name }));
                const spellNames = [...new Set(ownEffects.map((e) => e.label))];
                const cleanup = spellNames.flatMap((name) => findConcentrationCleanupEffects(name, ownEffects));
                const effectNames = [...new Set(cleanup.map((e) => e.label))];
                const label = effectNames.length > 0 ? effectNames.join(', ') : conc.spellName;
                const targetSummary = conc.targetNames.length > 0 ? ` on ${conc.targetNames.join(', ')}` : '';
                return (
                  <span className="muted-label">
                    {' '}• Dropping clears <strong>{label}</strong>{targetSummary}
                  </span>
                );
              })()}
            </span>
          </div>
          <div className="forge-row gap-2">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => store.rollConcentrationSave(store.pendingConcDc ?? 10)}
            >
              Roll CON Save (DC {store.pendingConcDc})
            </button>
            <button type="button" className="btn btn-danger" onClick={() => store.dropConcentration(store.rawChar.id)}>
              Drop Concentration
            </button>
          </div>
        </div>
      )}

      <div aria-live="polite" aria-atomic="true">
        {store.pendingMasteryPrompt && (
          <div
            className="subpanel forge-row-between app-banner-strip--alert"
            role="region"
            aria-label="Weapon Mastery prompt"
            data-testid="weapon-mastery-prompt-banner"
          >
            <div className="forge-row gap-3 wrap">
              <span className="badge">
                MASTERY: {store.pendingMasteryPrompt.mastery.toUpperCase()}
              </span>
              <span>{store.pendingMasteryPrompt.prompt}</span>
            </div>
            <div className="forge-row gap-2">
              <button
                type="button"
                className="btn btn-primary"
                onClick={store.applyPendingMastery}
              >
                Apply Mastery
              </button>
              <button
                type="button"
                className="btn"
                onClick={store.dismissMasteryPrompt}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
      </div>

      {store.pendingRollRequest && (
        <div
          className="subpanel forge-row-between"
          role="alert"
          style={{
            padding: '10px 16px',
            margin: '8px 16px 0',
            borderColor: 'var(--accent-amber-border)',
            background: 'var(--accent-amber-soft)',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div className="forge-row gap-3 wrap">
            <span className="badge" style={{ color: 'var(--accent-amber)', borderColor: 'var(--accent-amber-border)' }}>
              DM ROLL REQUEST
            </span>
            <strong>{store.pendingRollRequest.senderName}</strong> requests{' '}
            <strong>{store.pendingRollRequest.label}</strong>
            {store.pendingRollRequest.dc !== undefined && (
              <span className="badge tabular">DC {store.pendingRollRequest.dc}</span>
            )}
          </div>
          <div className="forge-row gap-2">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const req = store.pendingRollRequest;
                if (!req) return;
                let mod = 0;
                if (req.kind === 'save') {
                  const ab = store.resolvedSheet.abilities[req.abilityOrSkill as keyof typeof store.resolvedSheet.abilities];
                  mod = ab?.save.final ?? 0;
                } else if (req.kind === 'check') {
                  const sk = store.resolvedSheet.skills[req.abilityOrSkill as keyof typeof store.resolvedSheet.skills];
                  const ab = store.resolvedSheet.abilities[req.abilityOrSkill as keyof typeof store.resolvedSheet.abilities];
                  mod = sk?.final ?? ab?.modifier ?? 0;
                }
                const sign = mod >= 0 ? '+' : '';
                store.rollInlineExpression(
                  `${req.label}${req.dc ? ` (DC ${req.dc})` : ''}`,
                  `1d20${sign}${mod}`
                );
                store.dismissRollRequest();
              }}
            >
              Roll Now
            </button>
            <button type="button" className="btn" onClick={store.dismissRollRequest}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {store.liveStatus?.role === 'player' && store.activeSharedShop && (
        <div
          className="subpanel forge-stack gap-2 m-4"
          role="region"
          aria-label={`Live shop: ${store.activeSharedShop.name}`}
          data-testid="live-shop-player-card"
        >
          <div className="forge-row-between wrap gap-2">
            <div className="forge-row gap-2 wrap">
              <span className="badge">LIVE SHOP</span>
              <strong>{store.activeSharedShop.name}</strong>
              {store.activeSharedShop.priceModPct !== 0 && (
                <span className="badge tabular">
                  {store.activeSharedShop.priceModPct > 0 ? '+' : ''}
                  {store.activeSharedShop.priceModPct}%
                </span>
              )}
            </div>
            <span className="forge-muted text-sm">Shared by {store.activeSharedShop.senderName}</span>
          </div>
          <div className="forge-stack gap-1">
            {store.activeSharedShop.items.map((item) => (
              <div key={item.id} className="forge-list-row">
                <span className="text-md">
                  <strong>{item.name}</strong> ({item.category}) —{' '}
                  <span className="tabular">{item.priceGp} GP</span>
                </span>
                <div className="forge-row gap-2">
                  <span className="badge tabular">Stock: {item.stock}</span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={item.stock <= 0}
                    onClick={() => store.requestBuyFromSharedShop(item)}
                  >
                    Request Buy
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {(store.rawChar.conditions.length > 0 || store.rawChar.exhaustion > 0) && (
        <div
          className="subpanel forge-row-between wrap gap-2"
          role="status"
          aria-label="Active status effects"
          style={{ borderColor: 'var(--accent-amber-dark)' }}
        >
          <div className="pill-row">
            <strong className="text-sm">Active Status:</strong>
            {store.rawChar.conditions.map((cond) => (
              <button
                key={cond}
                type="button"
                className="pill active"
                onClick={() => store.toggleCondition(cond)}
                title={`Active condition: ${cond} (click to clear)`}
              >
                {cond} ×
              </button>
            ))}
            {store.rawChar.exhaustion > 0 && (
              <span className="badge">Exhaustion {store.rawChar.exhaustion}</span>
            )}
          </div>
        </div>
      )}
    </>
  );
}
