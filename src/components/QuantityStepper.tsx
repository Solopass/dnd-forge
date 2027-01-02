import type { ReactNode } from 'react';

export interface QuantityStepperProps {
  /** Human-readable name for the quantity being adjusted (e.g. "GP", "Torch quantity"). */
  label: string;
  /** Optional explicit aria-label override for the decrement button. */
  decreaseLabel?: string;
  /** Optional explicit aria-label override for the increment button. */
  increaseLabel?: string;
  /** Current value or formatted display node (e.g. `×3` or `15`). */
  displayValue: ReactNode;
  /** Optional prefix rendered before the decrement button (e.g. coin denomination). */
  prefix?: ReactNode;
  onDecrement: () => void;
  onIncrement: () => void;
  disableDecrement?: boolean;
  disableIncrement?: boolean;
  containerClassName?: string;
  buttonClassName?: string;
  valueClassName?: string;
  /** Render value as `<strong>` (default `<span>`). */
  strongValue?: boolean;
}

export function QuantityStepper({
  label,
  decreaseLabel,
  increaseLabel,
  displayValue,
  prefix,
  onDecrement,
  onIncrement,
  disableDecrement,
  disableIncrement,
  containerClassName = 'forge-row',
  buttonClassName = 'btn',
  valueClassName = 'tabular',
  strongValue = false,
}: QuantityStepperProps) {
  return (
    <div className={containerClassName} role="group" aria-label={label}>
      {prefix}
      <button
        type="button"
        className={buttonClassName}
        aria-label={decreaseLabel ?? `Decrease ${label}`}
        disabled={disableDecrement}
        onClick={onDecrement}
      >
        -
      </button>
      {strongValue ? (
        <strong className={valueClassName}>{displayValue}</strong>
      ) : (
        <span className={valueClassName}>{displayValue}</span>
      )}
      <button
        type="button"
        className={buttonClassName}
        aria-label={increaseLabel ?? `Increase ${label}`}
        disabled={disableIncrement}
        onClick={onIncrement}
      >
        +
      </button>
    </div>
  );
}
