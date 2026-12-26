import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { api } from '@/api';
import { ApiError, messageOf } from '@/api/client';
import { DateField } from '@/components/DateField';
import { useOverlay } from '@/components/Overlay';
import { PatientRow } from '@/components/records';
import { Banner, Button, Choice, Columns, Input, Loaded, Page, Panel, Row, T } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useQuery, useSubmit } from '@/hooks/useQuery';
import type { ScreenProps } from '@/navigation/types';
import { color, space } from '@/theme';
import type { ClinicalProfile, Patient, PatientSummary, Sex } from '@/types';
import { isDay, today } from '@/utils/dates';

const blank = { full_name: '', date_of_birth: '', phone: '', email: '', address: '', emergency_name: '', emergency_phone: '' };
const noClinical: ClinicalProfile = { blood_group: '', allergies: '', chronic_conditions: '', medical_history: '' };

export function PatientFormScreen({ route, navigation }: ScreenProps<'PatientForm'>) {
  const id = route.params?.id;
  const query = useQuery(() => api.patient(id!), [id], { enabled: !!id });
  if (!id) return <Form navigation={navigation} />;
  return query.data ? <Form patient={query.data} navigation={navigation} /> : <Page title="Edit patient" narrow><Panel flush><Loaded query={query}>{() => null}</Loaded></Panel></Page>;
}

function Form({ patient, navigation }: { patient?: Patient; navigation: ScreenProps<'PatientForm'>['navigation'] }) {
  const clinician = useAuth().user!.is_clinician;
  const { toast } = useOverlay();
  const [f, setF] = useState(patient ? Object.fromEntries(Object.keys(blank).map((k) => [k, patient[k as keyof typeof blank]])) as typeof blank : blank);
  const [sex, setSex] = useState<Sex | null>(patient?.sex ?? null);
  const [c, setC] = useState<ClinicalProfile>(patient?.clinical ?? noClinical);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [similar, setSimilar] = useState<PatientSummary[] | null>(null);
  const { busy, submit } = useSubmit();
  const bind = (k: keyof typeof blank) => ({ value: f[k], error: errors[k], onChangeText: (v: string) => setF((x) => ({ ...x, [k]: v })) });
  const clinical = (k: keyof ClinicalProfile) => ({ value: c[k], error: errors[`clinical.${k}`], onChangeText: (v: string) => setC((x) => ({ ...x, [k]: v })) });
  useEffect(() => { setSimilar(null); }, [f.full_name, f.phone, f.date_of_birth]);

  const save = (confirmDuplicate = false) => submit(async () => {
    const found: Record<string, string> = {};
    if (f.full_name.trim().length < 2) found.full_name = 'Enter the full name.';
    if (!isDay(f.date_of_birth)) found.date_of_birth = 'Enter the date of birth.';
    if (!sex) found.sex = 'Choose one.';
    if (!f.phone.trim()) found.phone = 'Enter a phone number.';
    setErrors(found);
    setError('');
    if (Object.keys(found).length) { setError('Some details are missing. They are marked below.'); return; }
    try {
      const saved = await api.savePatient({ ...f, email: f.email.trim(), sex: sex!, confirm_duplicate: confirmDuplicate, ...(clinician && { clinical: c }) }, patient?.id);
      toast(patient ? 'Patient details saved' : `${saved.full_name} registered as ${saved.code}`);
      if (patient) navigation.goBack(); else navigation.replace('Patient', { id: saved.id });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'possible_duplicate') { setSimilar(e.details.patients as PatientSummary[]); return; }
      if (e instanceof ApiError) setErrors(e.fields);
      setError(messageOf(e));
    }
  });

  return (
    <Page title={patient ? 'Edit patient' : 'Register a patient'} subtitle={patient ? `${patient.full_name}, ${patient.code}` : undefined} footer={
      <Row style={{ justifyContent: 'flex-end' }}>
        <Button tone="quiet" title="Go back" onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Patients'))} />
        <Button title={patient ? 'Save changes' : 'Register patient'} busy={busy} onPress={() => save()} />
      </Row>}>
      {error ? <Banner tone="red">{error}</Banner> : null}
      {similar ? (
        <Panel title="This patient may already be registered" flush>
          {similar.map((p) => <PatientRow key={p.id} p={p} />)}
          <View style={{ padding: space.lg, gap: space.md, alignItems: 'flex-start' }}>
            <T c={color.inkSoft}>Open the record above if it is the same person. Two records split one history.</T>
            <Button tone="secondary" title="This is a different person, save anyway" busy={busy} onPress={() => save(true)} />
          </View>
        </Panel>
      ) : null}
      <Columns>
        <Panel title="Personal details">
          <Input label="Full name" {...bind('full_name')} autoComplete="off" />
          <DateField label="Date of birth" value={f.date_of_birth} max={today()} error={errors.date_of_birth} onChange={(v) => setF((x) => ({ ...x, date_of_birth: v }))} />
          <Choice label="Sex" value={sex} onChange={setSex} error={errors.sex} options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }, { value: 'other', label: 'Other' }]} />
        </Panel>
        <Panel title="Contact">
          <Input label="Phone" {...bind('phone')} keyboardType="phone-pad" />
          <Input label="Email (optional)" {...bind('email')} keyboardType="email-address" autoCapitalize="none" />
          <Input label="Address (optional)" {...bind('address')} />
          <Input label="Emergency contact name (optional)" {...bind('emergency_name')} />
          <Input label="Emergency contact phone (optional)" {...bind('emergency_phone')} keyboardType="phone-pad" />
        </Panel>
      </Columns>
      {clinician ? (
        <Panel title="Medical background">
          <T v="small" c={color.inkSoft}>Only clinicians can see this section.</T>
          <Input label="Allergies" {...clinical('allergies')} hint="Separate with commas. Prescriptions are checked against this list by name." />
          <Input label="Long-term conditions" {...clinical('chronic_conditions')} />
          <Input label="Medical history" multiline {...clinical('medical_history')} />
          <Choice label="Blood group" value={c.blood_group} onChange={(v) => setC((x) => ({ ...x, blood_group: v }))}
            options={['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((v) => ({ value: v, label: v || 'Unknown' }))} />
        </Panel>
      ) : null}
    </Page>
  );
}
