import { usePreventRemove } from '@react-navigation/native';
import { CheckCheck, Pencil, Plus, Printer, ReceiptText, Save, Trash2 } from '@/components/icons';
import React, { useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';

import { api } from '@/api';
import { ApiError, messageOf } from '@/api/client';
import { DateField } from '@/components/DateField';
import { Dialog, useOverlay } from '@/components/Overlay';
import { useNav } from '@/components/records';
import { Banner, Button, Choice, Columns, Empty, Fact, Field, IconButton, Input, ListRow, Loaded, Page, Panel, Pill, Row, T } from '@/components/ui';
import { useClinic } from '@/context/ClinicContext';
import { printOrShare } from '@/documents/print';
import { prescriptionHtml } from '@/documents/templates';
import { useQuery, useSubmit } from '@/hooks/useQuery';
import type { ScreenProps } from '@/navigation/types';
import { color, radius, space } from '@/theme';
import type { Consultation, ConsultationInput, RxItem, Vitals } from '@/types';
import { addDays, age, dayOf, formatDateTime, formatDay, today } from '@/utils/dates';
import { sexName } from '@/utils/labels';

import { vitalsText } from './PatientProfileScreen';

type NumKey = 'bp_systolic' | 'bp_diastolic' | 'pulse' | 'respiratory_rate' | 'temperature' | 'spo2' | 'glucose' | 'weight_kg' | 'height_cm';
const numKeys: NumKey[] = ['bp_systolic', 'bp_diastolic', 'pulse', 'respiratory_rate', 'temperature', 'spo2', 'glucose', 'weight_kg', 'height_cm'];
const whole: NumKey[] = ['bp_systolic', 'bp_diastolic', 'pulse', 'respiratory_rate', 'spo2'];
const numLabel: Record<NumKey, string> = {
  bp_systolic: 'Systolic', bp_diastolic: 'Diastolic', pulse: 'Pulse', respiratory_rate: 'Respiratory rate', temperature: 'Temperature', spo2: 'SpO2',
  glucose: 'Blood glucose', weight_kg: 'Weight', height_cm: 'Height',
};
const emptyItem: RxItem = { medicine: '', strength: '', form: '', dose: '', frequency: '', duration: '', instructions: '' };

interface Draft {
  chief_complaint: string; notes: string; assessment: string; plan: string; follow_up_date: string; follow_up_advice: string;
  /** Vitals stay as typed text until saved, so nothing the clinician enters is reformatted. */
  nums: Record<NumKey, string>; temperature_unit: Vitals['temperature_unit']; glucose_unit: Vitals['glucose_unit']; glucose_context: Vitals['glucose_context'];
  items: RxItem[]; rxNotes: string;
}
const toDraft = (c: Consultation): Draft => ({
  chief_complaint: c.chief_complaint, notes: c.notes, assessment: c.assessment, plan: c.plan, follow_up_date: c.follow_up_date ?? '', follow_up_advice: c.follow_up_advice,
  nums: Object.fromEntries(numKeys.map((k) => [k, c.vitals[k] === null ? '' : String(c.vitals[k])])) as Draft['nums'],
  temperature_unit: c.vitals.temperature_unit, glucose_unit: c.vitals.glucose_unit, glucose_context: c.vitals.glucose_context,
  items: c.prescription?.items ?? [], rxNotes: c.prescription?.notes ?? '',
});

function toInput(d: Draft, version: number): { body?: ConsultationInput; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const nums = {} as Record<NumKey, number | null>;
  for (const k of numKeys) {
    const text = d.nums[k].trim();
    if (!text) { nums[k] = null; continue; }
    if (!(whole.includes(k) ? /^\d+$/ : /^\d+(\.\d+)?$/).test(text)) errors[k] = whole.includes(k) ? 'Use a whole number.' : 'Use a number.';
    nums[k] = Number(text);
  }
  d.items.forEach((i, n) => {
    for (const k of ['medicine', 'dose', 'frequency', 'duration'] as const) if (!i[k].trim()) errors[`rx${n}.${k}`] = 'Required';
  });
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    body: {
      version, chief_complaint: d.chief_complaint, notes: d.notes, assessment: d.assessment, plan: d.plan, follow_up_date: d.follow_up_date || null, follow_up_advice: d.follow_up_advice,
      vitals: { ...nums, temperature_unit: d.temperature_unit, glucose_unit: d.glucose_unit, glucose_context: d.glucose_context },
      prescription: { items: d.items, notes: d.rxNotes },
    },
  };
}

export function ConsultationScreen({ route }: ScreenProps<'Consultation'>) {
  const { id } = route.params;
  const query = useQuery(() => api.consultation(id), [id]);
  // While editing, a background reload must not replace what is being typed.
  const [record, setRecord] = useState<Consultation>();
  const [amending, setAmending] = useState(false);
  const loaded = query.data;
  useEffect(() => { if (loaded) setRecord((r) => (r && r.id === loaded.id && r.version === loaded.version ? r : loaded)); }, [loaded]);
  if (!record || record.id !== id) return <Page title="Consultation" narrow><Panel flush><Loaded query={query}>{() => null}</Loaded></Panel></Page>;
  const editing = record.can_edit && (record.status === 'draft' || amending);
  return editing
    ? <Editor key={record.id} c={record} amending={amending} onSaved={(c, done) => { setRecord(c); if (done) setAmending(false); }} onStopAmending={() => setAmending(false)} />
    : <Reader c={record} onAmend={() => setAmending(true)} />;
}

const who = (c: Consultation) => `Token ${c.token}, ${sexName[c.patient.sex].toLowerCase()}, ${age(c.patient.date_of_birth)}`;

function PatientContext({ c }: { c: Consultation }) {
  const history = useQuery(() => api.patientHistory(c.patient.id), [c.patient.id]);
  const nav = useNav();
  const clinical = c.patient.clinical;
  return (
    <>
      <Panel title="Background" action={<Button small tone="quiet" title="Full record" onPress={() => nav.navigate('Patient', { id: c.patient.id })} />}>
        <Fact label="Allergies" value={clinical?.allergies} strong />
        <Fact label="Long-term conditions" value={clinical?.chronic_conditions} strong />
        <Fact label="Medical history" value={clinical?.medical_history} />
      </Panel>
      <Panel title="Earlier consultations" flush>
        <Loaded query={history} rows={2}>
          {(all) => {
            const list = all.filter((h) => h.id !== c.id).slice(0, 5);
            if (!list.length) return <Empty title="This is the first one" />;
            return list.map((h, i) => (
              <ListRow key={h.id} last={i === list.length - 1}>
                <View style={{ flex: 1, gap: 2 }}>
                  <T v="strong">{`${formatDay(dayOf(h.started_at))}. ${h.chief_complaint}`}</T>
                  {h.assessment ? <T v="small">{h.assessment}</T> : null}
                  {vitalsText(h.vitals) ? <T v="small" c={color.inkSoft}>{vitalsText(h.vitals)}</T> : null}
                  {h.medicines.length ? <T v="small" c={color.inkSoft}>{h.medicines.join(', ')}</T> : null}
                </View>
              </ListRow>
            ));
          }}
        </Loaded>
      </Panel>
    </>
  );
}

function Editor({ c, amending, onSaved, onStopAmending }: { c: Consultation; amending: boolean; onSaved: (c: Consultation, done: boolean) => void; onStopAmending: () => void }) {
  const { toast, confirm } = useOverlay();
  const nav = useNav();
  const [d, setD] = useState(() => toDraft(c));
  const [saved, setSaved] = useState(() => JSON.stringify(toDraft(c)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [finishing, setFinishing] = useState(false);
  const { busy, submit } = useSubmit();
  const dirty = useMemo(() => JSON.stringify(d) !== saved, [d, saved]);
  const set = <K extends keyof Draft>(k: K) => (v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  usePreventRemove(dirty && !finishing, ({ data }) => confirm({
    title: 'Leave without saving?', message: 'Your latest changes to this consultation have not been saved.', confirm: 'Leave without saving', cancel: 'Keep writing', danger: true,
    run: () => { setFinishing(true); setTimeout(() => nav.dispatch(data.action), 0); },
  }));
  useEffect(() => {
    if (Platform.OS !== 'web' || !dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const attempt = (send: (body: ConsultationInput) => Promise<Consultation>, done: boolean, message: string) => submit(async () => {
    const { body, errors: found } = toInput(d, c.version);
    setErrors(found);
    setError('');
    if (!body) { setError('Some entries need attention. They are marked below.'); return; }
    try {
      const next = await send(body);
      const fresh = toDraft(next);
      setD(fresh);
      setSaved(JSON.stringify(fresh));
      toast(message);
      onSaved(next, done);
    } catch (e) {
      if (e instanceof ApiError) setErrors(Object.fromEntries(Object.entries(e.fields).map(([k, v]) => [k.replace('vitals.', '').replace(/^prescription\.items\.(\d+)\./, 'rx$1.'), v])));
      setError(messageOf(e));
    }
  });
  const save = () => attempt((b) => api.saveConsultation(c.id, b), false, 'Draft saved');
  const complete = () => confirm({
    title: 'Complete this consultation?',
    message: `The visit closes${d.items.length ? ', the prescription is issued' : ' without a prescription'}, and later changes need a reason.`,
    confirm: 'Complete consultation', cancel: 'Keep writing', run: () => { void attempt((b) => api.completeConsultation(c.id, b), true, 'Consultation completed'); },
  });
  const amend = () => confirm({
    title: 'Save this amendment?', message: 'The earlier version stays in the record.', confirm: 'Save amendment', reason: 'Why is it being changed?',
    run: (reason) => { void attempt((b) => api.amendConsultation(c.id, { ...b, reason }), true, 'Amendment saved'); },
  });

  /** Change the draft and drop the old error on that field. */
  const edit = (field: string, change: (x: Draft) => Draft) => { setD(change); if (errors[field]) setErrors(({ [field]: _, ...rest }) => rest); };
  const num = (k: NumKey, suffix: string) => (
    <Input key={k} label={numLabel[k]} value={d.nums[k]} suffix={suffix} error={errors[k]} keyboardType={whole.includes(k) ? 'number-pad' : 'decimal-pad'} boxStyle={{ flexBasis: 130 }}
      onChangeText={(v) => edit(k, (x) => ({ ...x, nums: { ...x.nums, [k]: v } }))} />
  );
  const item = (n: number, k: keyof RxItem, label: string, basis?: number, hint?: string) => (
    <Input label={label} value={d.items[n][k]} placeholder={hint} error={errors[`rx${n}.${k}`]} boxStyle={basis ? { flexBasis: basis } : undefined}
      onChangeText={(v) => edit(`rx${n}.${k}`, (x) => ({ ...x, items: x.items.map((i, m) => (m === n ? { ...i, [k]: v } : i)) }))} />
  );

  return (
    <Page title={c.patient.full_name} subtitle={who(c)} footer={
      <Row style={{ justifyContent: 'space-between' }}>
        <T v="small" c={dirty ? color.amber : color.inkSoft}>{dirty ? 'Unsaved changes' : `Saved ${formatDateTime(c.updated_at)}`}</T>
        <Row>
          {amending ? (
            <><Button tone="quiet" title="Stop amending" onPress={() => (dirty ? confirm({ title: 'Discard this amendment?', message: 'Your changes will not be saved.', confirm: 'Discard', danger: true, run: onStopAmending }) : onStopAmending())} />
              <Button icon={Save} title="Save amendment" busy={busy} disabled={!dirty} onPress={amend} /></>
          ) : (
            <><Button tone="secondary" icon={Save} title="Save draft" busy={busy} disabled={!dirty} onPress={save} /><Button icon={CheckCheck} title="Complete" disabled={busy} onPress={complete} /></>
          )}
        </Row>
      </Row>}>
      {c.patient.clinical?.allergies ? <Banner tone="red">{`Allergies: ${c.patient.clinical.allergies}`}</Banner> : null}
      {error ? <Banner tone="red">{error}</Banner> : null}
      {c.warnings.map((w) => <Banner key={w}>{w}</Banner>)}
      <Columns ratio={[2, 1]}>
        {[
          <React.Fragment key="a">
            <Panel title="Complaint and vitals">
              <Input label="Chief complaint" value={d.chief_complaint} onChangeText={set('chief_complaint')} error={errors.chief_complaint} />
              <Row gap={space.md} style={{ alignItems: 'flex-start' }}>{num('bp_systolic', 'mmHg')}{num('bp_diastolic', 'mmHg')}{num('pulse', 'bpm')}{num('spo2', '%')}</Row>
              <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
                {num('temperature', `°${d.temperature_unit}`)}
                <Choice label="Unit" value={d.temperature_unit} onChange={set('temperature_unit')} options={[{ value: 'F', label: '°F' }, { value: 'C', label: '°C' }]} />
                {num('respiratory_rate', '/min')}{num('weight_kg', 'kg')}{num('height_cm', 'cm')}
              </Row>
              <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
                {num('glucose', d.glucose_unit)}
                <Choice label="Unit" value={d.glucose_unit} onChange={set('glucose_unit')} options={[{ value: 'mg/dL', label: 'mg/dL' }, { value: 'mmol/L', label: 'mmol/L' }]} />
                <Choice label="Glucose taken" value={d.glucose_context} onChange={set('glucose_context')} options={[{ value: '', label: 'Not stated' }, { value: 'fasting', label: 'Fasting' }, { value: 'post_meal', label: 'After meal' }, { value: 'random', label: 'Random' }]} />
              </Row>
              {errors.vitals ? <T v="small" c={color.red}>{errors.vitals}</T> : null}
            </Panel>
            <Panel title="Notes">
              <Input label="Clinical notes" multiline value={d.notes} onChangeText={set('notes')} />
              <Input label="Assessment or diagnosis" multiline value={d.assessment} onChangeText={set('assessment')} />
              <Input label="Treatment plan" multiline value={d.plan} onChangeText={set('plan')} />
            </Panel>
            <Panel title="Prescription" action={<Button small tone="secondary" icon={Plus} title="Add medicine" onPress={() => setD((x) => ({ ...x, items: [...x.items, emptyItem] }))} />}>
              {!d.items.length ? <T c={color.inkSoft}>No medicines added. The app never suggests medicines or doses.</T> : null}
              {d.items.map((_, n) => (
                <View key={n} style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.control, padding: space.md, gap: space.md }}>
                  <Row style={{ justifyContent: 'space-between' }} wrap={false}><T v="strong">{`Medicine ${n + 1}`}</T><IconButton icon={Trash2} label={`Remove medicine ${n + 1}`} c={color.red} onPress={() => { setErrors({}); setD((x) => ({ ...x, items: x.items.filter((__, m) => m !== n) })); }} /></Row>
                  <Row gap={space.md} style={{ alignItems: 'flex-start' }}>{item(n, 'medicine', 'Name', 220)}{item(n, 'strength', 'Strength', 100)}{item(n, 'form', 'Form', 110, 'Tablet, syrup')}</Row>
                  <Row gap={space.md} style={{ alignItems: 'flex-start' }}>{item(n, 'dose', 'Dose', 120)}{item(n, 'frequency', 'How often', 150)}{item(n, 'duration', 'For how long', 120)}</Row>
                  {item(n, 'instructions', 'Instructions (optional)')}
                </View>
              ))}
              {d.items.length ? <Input label="Notes on the prescription (optional)" value={d.rxNotes} onChangeText={set('rxNotes')} /> : null}
            </Panel>
            <Panel title="Follow-up">
              <Row gap={space.md} style={{ alignItems: 'flex-end' }}>
                <DateField label="Date (optional)" value={d.follow_up_date} min={dayOf(c.started_at)} onChange={set('follow_up_date')} />
                <Field label="Quick pick"><Row>{[7, 14, 30].map((n) => <Button key={n} small tone="secondary" title={`${n} days`} onPress={() => set('follow_up_date')(addDays(today(), n))} />)}{d.follow_up_date ? <Button small tone="quiet" title="Clear" onPress={() => set('follow_up_date')('')} /> : null}</Row></Field>
              </Row>
              <Input label="Advice to the patient (optional)" value={d.follow_up_advice} onChangeText={set('follow_up_advice')} />
            </Panel>
          </React.Fragment>,
          <PatientContext key="b" c={c} />,
        ]}
      </Columns>
    </Page>
  );
}

function Reader({ c, onAmend }: { c: Consultation; onAmend: () => void }) {
  const { clinic } = useClinic();
  const { toast } = useOverlay();
  const nav = useNav();
  const [showHistory, setShowHistory] = useState(false);
  const revisions = useQuery(() => api.revisions(c.id), [c.id, c.version]);
  const rx = c.prescription;
  const print = async () => { try { await printOrShare(prescriptionHtml(clinic, c), `Prescription ${rx?.number}`); } catch { toast('The prescription could not be opened for printing.', 'error'); } };
  return (
    <Page title={c.patient.full_name} subtitle={who(c)} actions={
      <>
        {rx?.number ? <Button icon={Printer} title={Platform.OS === 'web' ? 'Print prescription' : 'Share prescription'} onPress={() => void print()} /> : null}
        {c.can_edit ? <Button tone="secondary" icon={ReceiptText} title="Bill this visit" onPress={() => nav.navigate('NewInvoice', { patientId: c.patient.id, visitId: c.visit_id })} /> : null}
        {c.can_edit ? <Button tone="secondary" icon={Pencil} title="Amend" onPress={onAmend} /> : null}
      </>}>
      <Row><Pill text="Completed" tone="teal" /><T v="small" c={color.inkSoft}>{`${c.doctor.full_name}, ${formatDateTime(c.completed_at ?? c.started_at)}`}</T></Row>
      {c.patient.clinical?.allergies ? <Banner tone="red">{`Allergies: ${c.patient.clinical.allergies}`}</Banner> : null}
      {c.warnings.map((w) => <Banner key={w}>{w}</Banner>)}
      <Columns ratio={[2, 1]}>
        {[
          <React.Fragment key="a">
            <Panel title="Consultation">
              <Fact label="Chief complaint" value={c.chief_complaint} strong /><Fact label="Vitals" value={vitalsText(c.vitals)} /><Fact label="Clinical notes" value={c.notes} />
              <Fact label="Assessment or diagnosis" value={c.assessment} /><Fact label="Treatment plan" value={c.plan} />
              <Fact label="Follow-up" value={[c.follow_up_date && formatDay(c.follow_up_date), c.follow_up_advice].filter(Boolean).join('. ')} />
            </Panel>
            <Panel title={rx?.number ? `Prescription ${rx.number}` : 'Prescription'} flush>
              {rx?.items.length ? rx.items.map((i, n) => (
                <ListRow key={n} last={n === rx.items.length - 1}><View style={{ flex: 1 }}><T v="strong">{[i.medicine, i.strength, i.form].filter(Boolean).join(', ')}</T><T>{`${i.dose}, ${i.frequency}, for ${i.duration}`}</T>{i.instructions ? <T v="small" c={color.inkSoft}>{i.instructions}</T> : null}</View></ListRow>
              )) : <Empty title="Nothing was prescribed" />}
            </Panel>
            {revisions.data?.length ? <Panel title="Amendments" action={<Button small tone="quiet" title="Show earlier versions" onPress={() => setShowHistory(true)} />}><T>{`Changed ${revisions.data.length} ${revisions.data.length === 1 ? 'time' : 'times'}. Latest reason: ${revisions.data[0].reason}`}</T></Panel> : null}
          </React.Fragment>,
          <PatientContext key="b" c={c} />,
        ]}
      </Columns>
      {showHistory ? (
        <Dialog title="Earlier versions" width={640} onClose={() => setShowHistory(false)}>
          {revisions.data!.map((r) => (
            <View key={r.version} style={{ gap: space.sm, borderBottomWidth: 1, borderBottomColor: color.line, paddingBottom: space.lg }}>
              <T v="strong">{`Before the change on ${formatDateTime(r.created_at)}`}</T><T v="small" c={color.inkSoft}>{`${r.changed_by}: ${r.reason}`}</T>
              <Fact label="Chief complaint" value={r.snapshot.chief_complaint} /><Fact label="Notes" value={r.snapshot.notes} /><Fact label="Assessment" value={r.snapshot.assessment} /><Fact label="Plan" value={r.snapshot.plan} />
            </View>
          ))}
        </Dialog>
      ) : null}
    </Page>
  );
}
