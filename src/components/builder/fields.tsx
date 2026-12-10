import { Children, cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react';

/** A labelled form control with an optional error line. The label wraps the control so the text finds it. */
export function Field({ label, error, hint, className, children }: { label: string; error?: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  const errorId = useId();
  // a field with an error marks its control invalid and points it at the error text (screen readers read both)
  const control =
    error && Children.count(children) === 1 && isValidElement(children)
      ? cloneElement(children as ReactElement<Record<string, unknown>>, { 'aria-invalid': true, 'aria-describedby': errorId })
      : children;
  return (
    <label className={`forge-field${className ? ` ${className}` : ''}${error ? ' builder-invalid' : ''}`}>
      <span className="forge-label">{label}</span>
      {control}
      {hint && <span className="forge-muted text-sm">{hint}</span>}
      {error && <span id={errorId} className="builder-error" role="alert">{error}</span>}
    </label>
  );
}

interface TextProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: ReactNode;
  placeholder?: string;
  className?: string;
  tabular?: boolean;
}

export function TextField({ label, value, onChange, error, hint, placeholder, className, tabular }: TextProps) {
  return (
    <Field label={label} error={error} hint={hint} className={className}>
      <input type="text" className={`forge-input${tabular ? ' tabular' : ''}`} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

export function AreaField({ label, value, onChange, error, placeholder, rows = 3 }: { label: string; value: string; onChange: (v: string) => void; error?: string; placeholder?: string; rows?: number }) {
  return (
    <Field label={label} error={error}>
      <textarea rows={rows} className="forge-input" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

export function SelectField<T extends string>({ label, value, options, onChange, error }: { label: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (v: T) => void; error?: string }) {
  return (
    <Field label={label} error={error}>
      <select className="forge-input" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </Field>
  );
}

export function CheckField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="forge-row">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
export const opts = <T extends string>(values: readonly T[], label: (v: T) => string = cap): Array<{ value: T; label: string }> =>
  values.map((v) => ({ value: v, label: label(v) }));
