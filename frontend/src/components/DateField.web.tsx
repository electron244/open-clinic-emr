
import { color, font, radius } from '@/theme';

import { Field } from './ui';

interface Props { label: string; value: string; onChange: (v: string) => void; error?: string; hint?: string; min?: string; max?: string; mode?: 'date' | 'time' }

/** The browser's own picker, styled to match. Values are YYYY-MM-DD or HH:MM. */
export function DateField({ label, value, onChange, error, hint, min, max, mode = 'date' }: Props) {
  return (
    <Field label={label} error={error} hint={hint} style={{ minWidth: 150 }}>
      <input type={mode} aria-label={label} value={value} min={min} max={max} onChange={(e) => onChange(e.target.value)}
        style={{ height: 44, boxSizing: 'border-box', width: '100%', padding: '0 12px', borderRadius: radius.control, border: `1px solid ${error ? color.red : '#A9BFCC'}`, fontFamily: font.regular, fontSize: 16, color: color.ink, background: color.surface }} />
    </Field>
  );
}
