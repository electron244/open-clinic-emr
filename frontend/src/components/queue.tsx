/** Queue rows, check-in and correction dialogs, shared by the home and queue screens. */
import { BellRing, Pencil, ReceiptText, Stethoscope, Undo2 } from '@/components/icons';
import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/api';
import { ApiError, messageOf } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { useClinic } from '@/context/ClinicContext';
import { useSubmit } from '@/hooks/useQuery';
import { color, space } from '@/theme';
import type { Appointment, PatientSummary, Visit } from '@/types';
import { formatTime, minutesSince } from '@/utils/dates';

import { Dialog, useOverlay } from './Overlay';
import { PatientPicker } from './PatientPicker';
import { InvoicePill, VisitPill, useNav } from './records';
import { Token } from './Token';
import { Banner, Button, Choice, Input, ListRow, Panel, Pill, Row, T, Toggle, useWide } from './ui';

export const QUEUE_POLL_MS = 8000;

export function RefreshNote({ updatedAt }: { updatedAt?: number }) {
  return <T v="small" c={color.inkSoft}>{updatedAt ? `Checked ${formatTime(new Date(updatedAt).toISOString())}. Refreshes every ${QUEUE_POLL_MS / 1000} seconds.` : ' '}</T>;
}

/** Runs a queue action, reports it, then reloads. */
export function useQueueActions(reload: () => void) {
  const { toast, confirm } = useOverlay();
  const nav = useNav();
  const { user } = useAuth();
  const { busy, submit } = useSubmit();
  const run = (work: () => Promise<unknown>, done: string) => submit(async () => {
    try { await work(); toast(done); } catch (e) { toast(messageOf(e), 'error'); }
    reload();
  });
  return {
    busy,
    callNext: (doctorId: string) => submit(async () => {
      try {
        const v = await api.callNext(doctorId);
        toast(`Token ${v.token} called: ${v.patient.full_name}`);
        if (v.consultation_id && v.doctor.id === user!.id) nav.navigate('Consultation', { id: v.consultation_id });
      } catch (e) { toast(messageOf(e), 'error'); }
      reload();
    }),
    callIn: (v: Visit) => run(() => api.callIn(v.id), `Token ${v.token} called: ${v.patient.full_name}`),
    putBack: (v: Visit) => confirm({
      title: 'Put back in the queue?', message: `${v.patient.full_name} keeps token ${v.token}. This only works if no notes have been written.`, confirm: 'Put back',
      run: async () => { await api.returnToWaiting(v.id); toast(`Token ${v.token} is waiting again`); reload(); },
    }),
    cancel: (v: Visit) => confirm({
      title: `Cancel token ${v.token}?`, message: `${v.patient.full_name} leaves today's queue. The token is not reused.`, confirm: 'Cancel visit', cancel: 'Keep visit', danger: true, reason: 'Reason',
      run: async (reason) => { await api.cancelVisit(v.id, reason); toast(`Token ${v.token} cancelled`); reload(); },
    }),
  };
}

export function VisitRow({ v, last, actions, onEdit, compact }: {
  v: Visit; last?: boolean; compact?: boolean; actions: ReturnType<typeof useQueueActions>; onEdit?: (v: Visit) => void;
}) {
  const nav = useNav();
  const wide = useWide();
  const { user } = useAuth();
  const mine = v.doctor.id === user!.id;
  const canRun = user!.role !== 'doctor' || mine;
  const detail = [
    v.position ? (v.position === 1 ? 'Next' : `${v.position} in line`) : null,
    v.status === 'waiting' ? `waiting ${minutesSince(v.checked_in_at)}` : v.status === 'in_consultation' ? `called ${formatTime(v.started_at!)}` : v.cancel_reason || null,
    mine ? null : v.doctor.full_name,
  ].filter(Boolean).join(', ');
  const buttons = (
    <Row style={{ justifyContent: wide ? 'flex-end' : 'flex-start' }}>
      {v.status === 'waiting' && canRun ? <Button small tone="secondary" icon={BellRing} title="Call in" disabled={actions.busy} onPress={() => actions.callIn(v)} /> : null}
      {v.status === 'waiting' && onEdit ? <Button small tone="quiet" icon={Pencil} title="Change" onPress={() => onEdit(v)} /> : null}
      {v.status === 'in_consultation' && canRun && !compact ? <Button small tone="quiet" icon={Undo2} title="Put back" onPress={() => actions.putBack(v)} /> : null}
      {v.consultation_id && (mine || v.status === 'completed') ? <Button small tone="secondary" icon={Stethoscope} title={v.status === 'completed' ? 'View notes' : 'Open consultation'} onPress={() => nav.navigate('Consultation', { id: v.consultation_id! })} /> : null}
      {v.invoice_id ? (canRun ? <Button small tone="quiet" icon={ReceiptText} title="Bill" onPress={() => nav.navigate('Invoice', { id: v.invoice_id! })} /> : null)
        : v.status === 'completed' && canRun ? <Button small tone="secondary" icon={ReceiptText} title="Make bill" onPress={() => nav.navigate('NewInvoice', { patientId: v.patient.id, visitId: v.id })} /> : null}
    </Row>
  );
  return (
    <ListRow last={last}>
      <Token value={v.token} active={v.status === 'in_consultation'} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Row gap={space.sm}>
          <T v="strong">{v.patient.full_name}</T>
          {v.priority && v.status === 'waiting' ? <Pill text="Priority" tone="red" /> : null}
          {v.status !== 'waiting' ? <VisitPill status={v.status} /> : null}
          {v.invoice_status && !compact ? <InvoicePill status={v.invoice_status} /> : null}
        </Row>
        <T v="small" c={color.inkSoft}>{[v.reason, detail].filter(Boolean).join('. ')}</T>
        {!wide ? <View style={{ marginTop: space.sm }}>{buttons}</View> : null}
      </View>
      {wide ? buttons : null}
    </ListRow>
  );
}

/** The one large thing on the screen: who is with the doctor now. */
export function NowServing({ visit, nextUp, doctorId, title, actions }: {
  visit?: Visit; nextUp?: Visit; doctorId: string; title: string; actions: ReturnType<typeof useQueueActions>;
}) {
  const nav = useNav();
  const { user } = useAuth();
  const mine = doctorId === user!.id;
  return (
    <Panel title={title}>
      <Row gap={space.xl}>
        <Token value={visit?.token ?? '–'} size="xl" active={!!visit} />
        <View style={{ flex: 1, minWidth: 200, gap: space.sm }}>
          <T v="title">{visit ? visit.patient.full_name : mine ? 'Nobody is with you' : 'Nobody is with the doctor'}</T>
          <T c={color.inkSoft}>{visit ? [visit.reason, `called ${formatTime(visit.started_at!)}`].filter(Boolean).join(', ') : nextUp ? `Next is token ${nextUp.token}, ${nextUp.patient.full_name}` : 'Nobody is waiting either.'}</T>
          <Row>
            {visit && mine && visit.consultation_id ? <Button icon={Stethoscope} title="Open consultation" onPress={() => nav.navigate('Consultation', { id: visit.consultation_id! })} /> : null}
            {!visit && nextUp ? <Button icon={BellRing} title={`Call token ${nextUp.token}`} busy={actions.busy} onPress={() => actions.callNext(doctorId)} /> : null}
          </Row>
        </View>
      </Row>
    </Panel>
  );
}

export function CheckInDialog({ onClose, onDone, patient: initial, appointment }: {
  onClose: () => void; onDone: (v: Visit) => void; patient?: PatientSummary; appointment?: Appointment;
}) {
  const { doctors } = useClinic();
  const { user } = useAuth();
  const nav = useNav();
  const { toast } = useOverlay();
  const [patient, setPatient] = useState<PatientSummary | null>(initial ?? appointment?.patient ?? null);
  const [doctor, setDoctor] = useState<string | null>(appointment?.doctor.id ?? (doctors.find((d) => d.id === user!.id) ?? (doctors.length === 1 ? doctors[0] : undefined))?.id ?? null);
  const [reason, setReason] = useState(appointment?.reason ?? '');
  const [priority, setPriority] = useState(false);
  const [error, setError] = useState('');
  const { busy, submit } = useSubmit();
  const go = () => submit(async () => {
    if (!patient || !doctor) { setError(patient ? 'Choose a doctor.' : 'Choose a patient.'); return; }
    try {
      const v = await api.checkIn({ patient_id: patient.id, doctor_id: doctor, appointment_id: appointment?.id, reason, priority });
      toast(`Token ${v.token} given to ${v.patient.full_name}`);
      onDone(v);
      onClose();
    } catch (e) { setError(messageOf(e)); }
  });
  return (
    <Dialog title="Check in a patient" onClose={onClose} width={580} footer={<Button title="Give token" busy={busy} onPress={go} />}>
      {error ? <Banner tone="red">{error}</Banner> : null}
      <PatientPicker value={patient} onChange={appointment ? undefined : setPatient} onRegister={() => { onClose(); nav.navigate('PatientForm'); }} />
      {doctors.length ? <Choice label="Doctor" value={doctor} onChange={setDoctor} options={doctors.map((d) => ({ value: d.id, label: d.full_name }))} />
        : <Banner>No doctor is set up yet. The clinic owner can add one in Settings.</Banner>}
      <Input label="Reason for visit (optional)" value={reason} onChangeText={setReason} maxLength={300} />
      <Toggle label="Priority" hint="Called before other waiting patients." value={priority} onChange={setPriority} />
    </Dialog>
  );
}

export function EditVisitDialog({ visit, onClose, reload, onCancelVisit }: { visit: Visit; onClose: () => void; reload: () => void; onCancelVisit: () => void }) {
  const { doctors } = useClinic();
  const { toast } = useOverlay();
  const [doctor, setDoctor] = useState(visit.doctor.id);
  const [reason, setReason] = useState(visit.reason);
  const [priority, setPriority] = useState(visit.priority);
  const [error, setError] = useState('');
  const { busy, submit } = useSubmit();
  const go = () => submit(async () => {
    try {
      const v = await api.correctVisit(visit.id, { doctor_id: doctor, reason, priority });
      toast(v.token !== visit.token || v.doctor.id !== visit.doctor.id ? `Moved to ${v.doctor.full_name} with new token ${v.token}` : `Token ${v.token} updated`);
      onClose();
      reload();
    } catch (e) { setError(e instanceof ApiError ? e.message : messageOf(e)); }
  });
  return (
    <Dialog title={`Token ${visit.token}, ${visit.patient.full_name}`} onClose={onClose} footer={
      <Row style={{ justifyContent: 'space-between' }}>
        <Button tone="danger" title="Cancel visit" onPress={() => { onClose(); onCancelVisit(); }} />
        <Button title="Save changes" busy={busy} onPress={go} />
      </Row>}>
      {error ? <Banner tone="red">{error}</Banner> : null}
      <Choice label="Doctor" value={doctor} onChange={setDoctor} options={doctors.map((d) => ({ value: d.id, label: d.full_name }))} />
      {doctor !== visit.doctor.id ? <Banner tone="blue">{'Moving to another doctor gives a new token at the end of that queue.'}</Banner> : null}
      <Input label="Reason for visit" value={reason} onChangeText={setReason} maxLength={300} />
      <Toggle label="Priority" hint="Called before other waiting patients." value={priority} onChange={setPriority} />
    </Dialog>
  );
}
