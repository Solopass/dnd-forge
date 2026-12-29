import type { CombatantNode } from '../../types/combat';
import type { CreatureSize } from '../../types/compendium';
import { copyToClipboard, type ContextMenuItem } from '../ContextMenu';

const QUICK_CONDITIONS = ['prone', 'grappled', 'poisoned', 'restrained', 'blinded', 'stunned'] as const;

const SIZE_OPTIONS: ReadonlyArray<{ size: CreatureSize; short: string; label: string }> = [
  { size: 'tiny', short: 'T', label: 'Tiny' },
  { size: 'small', short: 'S', label: 'Small' },
  { size: 'medium', short: 'M', label: 'Medium' },
  { size: 'large', short: 'L', label: 'Large' },
  { size: 'huge', short: 'H', label: 'Huge' },
  { size: 'gargantuan', short: 'G', label: 'Gargantuan' },
];

export interface CombatantMenuOptions {
  node: CombatantNode;
  targeted: boolean;
  /** True when the viewer is a player looking at a non-PC token (hide numeric stats & DM actions). */
  hideHp: boolean;
  /** True when the viewer cannot edit this combatant (e.g., player on another PC or non-PC). */
  readOnly: boolean;
  /** True when the viewer is in DM view (shows hide/show and remove). */
  isDm: boolean;
  onToggleTarget?: (id: string) => void;
  onInspect?: (id: string) => void;
  onAdjustHp?: (id: string, delta: number) => void;
  onToggleCondition?: (id: string, condition: string) => void;
  onSetSize?: (id: string, size: CreatureSize) => void;
  onToggleHidden?: (id: string) => void;
  onRemove?: (id: string) => void;
  /** Row-only extras (used by CombatantRowCard). */
  isExpanded?: boolean;
  onToggleExpanded?: () => void;
  onMoveOrder?: (id: string, delta: -1 | 1) => void;
  /** Optional deep link to Settings -> sound/sheet-size etc. */
  onOpenSettings?: () => void;
}

/**
 * Shared context-menu builder for both `BattlemapTokenLayer` and `CombatantRowCard` so token and
 * encounter-drawer right-click menus stay consistent and enforce the same `hideHp`/`readOnly`/`isDm` guards.
 */
export function buildCombatantMenuItems(opts: CombatantMenuOptions): ContextMenuItem[] {
  const {
    node,
    targeted,
    hideHp,
    readOnly,
    isDm,
    onToggleTarget,
    onInspect,
    onAdjustHp,
    onToggleCondition,
    onSetSize,
    onToggleHidden,
    onRemove,
    isExpanded,
    onToggleExpanded,
    onMoveOrder,
  } = opts;

  const items: ContextMenuItem[] = [];

  items.push({ key: 'g-combatant', group: node.name });

  if (onToggleTarget) {
    items.push({
      key: 'target',
      label: targeted ? 'Untarget' : 'Target',
      onSelect: () => onToggleTarget(node.id),
    });
  }

  if (onToggleExpanded) {
    items.push({
      key: 'expand',
      label: isExpanded ? 'Collapse row' : 'Expand row',
      onSelect: () => onToggleExpanded(),
    });
  }

  if (onInspect && !hideHp) {
    items.push({
      key: 'inspect',
      label: 'Inspect statblock',
      onSelect: () => onInspect(node.id),
    });
  }

  items.push({
    key: 'copy-name',
    label: 'Copy name',
    onSelect: () => copyToClipboard(node.name),
  });

  if (!readOnly && onAdjustHp) {
    items.push({
      key: 'hp-quick',
      label: 'Quick HP',
      pills: [
        { key: 'hp-m5', label: '−5', title: 'Deal 5 damage', onSelect: () => onAdjustHp(node.id, -5) },
        { key: 'hp-m1', label: '−1', title: 'Deal 1 damage', onSelect: () => onAdjustHp(node.id, -1) },
        { key: 'hp-p1', label: '+1', title: 'Heal 1 HP', onSelect: () => onAdjustHp(node.id, 1) },
        { key: 'hp-p5', label: '+5', title: 'Heal 5 HP', onSelect: () => onAdjustHp(node.id, 5) },
      ],
    });
  }

  if (!readOnly && onToggleCondition) {
    const active = new Set(node.conditions.map((c) => c.toLowerCase()));
    items.push({
      key: 'conditions',
      label: 'Conditions',
      pills: QUICK_CONDITIONS.map((cond) => ({
        key: `cond-${cond}`,
        label: cond[0]!.toUpperCase() + cond.slice(1),
        active: active.has(cond),
        onSelect: () => onToggleCondition(node.id, cond),
      })),
    });
  }

  if (isDm && !readOnly && (onMoveOrder || onSetSize || onToggleHidden || onRemove)) {
    items.push({ key: 'g-dm', group: 'DM' });

    if (onMoveOrder) {
      items.push({
        key: 'move-up',
        label: 'Move up in initiative',
        onSelect: () => onMoveOrder(node.id, -1),
      });
      items.push({
        key: 'move-down',
        label: 'Move down in initiative',
        onSelect: () => onMoveOrder(node.id, 1),
      });
    }

    if (onSetSize) {
      const currentSize = node.size ?? 'medium';
      items.push({
        key: 'size',
        label: 'Size',
        closeOnSelect: true,
        pills: SIZE_OPTIONS.map((opt) => ({
          key: `size-${opt.size}`,
          label: opt.short,
          title: opt.label,
          active: currentSize === opt.size,
          onSelect: () => onSetSize(node.id, opt.size),
        })),
      });
    }

    if (onToggleHidden) {
      items.push({
        key: 'toggle-hidden',
        label: node.hidden ? 'Reveal to players' : 'Hide from players',
        onSelect: () => onToggleHidden(node.id),
      });
    }

    if (onRemove) {
      items.push({
        key: 'remove',
        label: 'Remove from encounter',
        danger: true,
        onSelect: () => onRemove(node.id),
      });
    }
  }

  return items;
}
