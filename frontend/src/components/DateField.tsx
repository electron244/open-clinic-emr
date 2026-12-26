import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable } from 'react-native';

import { TOUCH, color, radius } from '@/theme';
import { formatDay } from '@/utils/dates';

import { Button, Field, T } from './ui';

interface Props { label: string; value: string; onChange: (v: string) => void; error?: string; hint?: string; min?: string; max?: string; mode?: 'date' | 'time' }
const pad = (n: number) => String(n).padStart(2, '0');
const toDate = (v: string, mode: 'date' | 'time') => {
  const now = new Date();
  if (!v) return now;
  if (mode === 'time') { const [h, m] = v.split(':').map(Number); now.setHours(h, m, 0, 0); return now; }
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** Phone version, using the system picker. Values are YYYY-MM-DD or HH:MM. */
export function DateField({ label, value, onChange, error, hint, min, max, mode = 'date' }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Field label={label} error={error} hint={hint} style={{ minWidth: 150 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => setOpen(true)}
        style={{ minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderRadius: radius.control, borderColor: error ? color.red : '#A9BFCC', backgroundColor: color.surface }}>
        <T c={value ? color.ink : '#6B8290'}>{value ? (mode === 'date' ? formatDay(value) : value) : mode === 'date' ? 'Choose a date' : 'Choose a time'}</T>
      </Pressable>
      {open ? (
        <>
          <DateTimePicker value={toDate(value, mode)} mode={mode} display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            minimumDate={min ? toDate(min, 'date') : undefined} maximumDate={max ? toDate(max, 'date') : undefined}
            onChange={(event, d) => {
              if (Platform.OS !== 'ios') setOpen(false);
              if (event.type === 'dismissed' || !d) return;
              onChange(mode === 'date' ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : `${pad(d.getHours())}:${pad(d.getMinutes())}`);
            }} />
          {Platform.OS === 'ios' ? <Button small tone="secondary" title="Done" onPress={() => setOpen(false)} /> : null}
        </>
      ) : null}
    </Field>
  );
}
