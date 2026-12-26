import { X } from '@/components/icons';
import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/api';
import { useDebounced, useQuery } from '@/hooks/useQuery';
import { color, radius, space } from '@/theme';
import type { PatientSummary } from '@/types';
import { age } from '@/utils/dates';

import { Button, Field, IconButton, ListRow, Loaded, Row, SearchBox, T } from './ui';

/** Find a registered patient by name, phone or ID. */
export function PatientPicker({ value, onChange, onRegister, error }: {
  value: PatientSummary | null; /** Leave out when the patient is already decided. */ onChange?: (p: PatientSummary | null) => void; onRegister?: () => void; error?: string;
}) {
  const [q, setQ] = useState('');
  const term = useDebounced(q);
  const query = useQuery(() => api.patients({ q: term, page_size: 6 }), [term], { enabled: !value });
  if (value) {
    return (
      <Field label="Patient">
        <Row wrap={false} style={{ backgroundColor: color.blueSoft, borderRadius: radius.control, paddingLeft: space.md }}>
          <View style={{ flex: 1, paddingVertical: space.sm }}>
            <T v="strong">{value.full_name}</T>
            <T v="small" c={color.inkSoft}>{`${value.code}, ${age(value.date_of_birth)}, ${value.phone}`}</T>
          </View>
          {onChange ? <IconButton icon={X} label="Choose another patient" onPress={() => onChange(null)} /> : null}
        </Row>
      </Field>
    );
  }
  return (
    <Field label="Patient" error={error}>
      <Row><SearchBox value={q} onChange={setQ} placeholder="Search by name, phone or ID" /></Row>
      <View style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.control, overflow: 'hidden' }}>
        <Loaded query={query} rows={2} empty={
          <View style={{ padding: space.lg, gap: space.sm, alignItems: 'flex-start' }}>
            <T>{term ? `No patient matches “${term}”.` : 'No patients are registered yet.'}</T>
            {onRegister ? <Button small tone="secondary" title="Register a patient" onPress={onRegister} /> : null}
          </View>}>
          {(d) => d.items.map((p, i) => (
            <ListRow key={p.id} onPress={() => onChange?.(p)} last={i === d.items.length - 1} label={`Choose ${p.full_name}`}>
              <View style={{ flex: 1 }}><T v="strong">{p.full_name}</T><T v="small" c={color.inkSoft}>{`${p.code}, ${age(p.date_of_birth)}`}</T></View>
              <T v="small" c={color.inkSoft}>{p.phone}</T>
            </ListRow>
          ))}
        </Loaded>
      </View>
    </Field>
  );
}
