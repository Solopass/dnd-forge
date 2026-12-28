export interface Position3D {
  x: number;
  y: number;
  /** Vertical elevation in feet (default 0). */
  elevationFt?: number;
}

/**
 * Computes distance in feet between two grid positions taking vertical elevation into account.
 * Defaults to the 5e grid Chebyshev rule (`max(dx, dy, dz)`). Set `metric: 'euclidean'` for true 3D distance.
 */
export function distance3dFt(
  a: Position3D,
  b: Position3D,
  cellSizeFt = 5,
  metric: 'grid' | 'euclidean' = 'grid'
): number {
  const dx = Math.abs(a.x - b.x) * cellSizeFt;
  const dy = Math.abs(a.y - b.y) * cellSizeFt;
  const dz = Math.abs((a.elevationFt ?? 0) - (b.elevationFt ?? 0));
  if (metric === 'euclidean') {
    return Math.round(Math.sqrt(dx * dx + dy * dy + dz * dz) * 10) / 10;
  }
  return Math.max(dx, dy, dz);
}

export type MountControl = 'controlled' | 'independent';

export interface MountRules {
  control: MountControl;
  effectiveSpeedFt: number;
  actions: readonly string[];
  sharesTurn: boolean;
}

/** Returns movement and action rules for a mounted creature under 5e controlled vs. independent rules. */
export function resolveMountRules(mountSpeedFt: number, control: MountControl): MountRules {
  const speed = Number.isFinite(mountSpeedFt) ? Math.max(0, Math.floor(mountSpeedFt)) : 0;
  if (control === 'controlled') {
    return {
      control,
      effectiveSpeedFt: speed,
      actions: ['Dash', 'Disengage', 'Dodge'],
      sharesTurn: true,
    };
  }
  return {
    control,
    effectiveSpeedFt: speed,
    actions: ['Acts independently on its own turn'],
    sharesTurn: false,
  };
}
