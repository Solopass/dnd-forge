interface DamageTypeSelectProps {
  actName: string;
  options: readonly string[];
  value: string;
  onChange: (next: string) => void;
  className?: string;
}

/** Shared cast-time element picker for choice-damage spells (e.g. Chromatic Orb, Dragon's Breath). */
export function DamageTypeSelect({ actName, options, value, onChange, className }: DamageTypeSelectProps) {
  if (options.length < 2) return null;
  return (
    <select
      aria-label={`Damage type for ${actName}`}
      className={className ? `forge-input ${className}` : 'forge-input'}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((dt) => (
        <option key={dt} value={dt}>
          {dt.charAt(0).toUpperCase() + dt.slice(1)}
        </option>
      ))}
    </select>
  );
}
