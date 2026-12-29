import { useEffect, useState } from 'react';
import { isValidHex } from './themeStudioData';

interface HexOverrideInputProps {
  label: string;
  value: string;
  onCommit: (hex: string) => void;
  onClear: () => void;
}

export function HexOverrideInput({ label, value, onCommit, onClear }: HexOverrideInputProps) {
  const [text, setText] = useState(value);
  useEffect(() => {
    setText(value);
  }, [value]);

  return (
    <input
      type="text"
      aria-label={`${label} hex`}
      className="forge-input theme-hex-input"
      value={text}
      placeholder="auto"
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        const trimmed = next.trim();
        if (!trimmed) onClear();
        else if (isValidHex(trimmed)) onCommit(trimmed);
      }}
      onBlur={() => {
        const trimmed = text.trim();
        if (!trimmed) onClear();
        else if (isValidHex(trimmed)) onCommit(trimmed);
        else setText(value);
      }}
    />
  );
}
