import { CalendarPlus, ChevronLeft, ChevronRight } from '@/components/icons';
import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/api';
import { messageOf } from '@/api/client';
import { DateField } from '@/components/DateField';
import { Dialog, useOverlay } from '@/components/Overlay';
import { PatientPicker } from '@/components/PatientPicker';
import { CheckInDialog } from '@/components/queue';
import { AppointmentPill, useNav } from '@/components/records';
import { Banner, Button, Choice, Columns, Empty, IconButton, Input, ListRow, Loaded, Page, Panel, Row, T, useWide } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useClinic } from '@/context/ClinicContext';
import { useQuery, useSubmit } from '@/hooks/useQuery';
import { color, space } from '@/theme';
import type { Appointment, PatientSummary } from '@/types';
import { addDays, clinicTime, clockInput, dayOf, formatDay, formatTime, today } from '@/utils/dates';

function BookDialog({ day, existing, onClose, onDone }: { day: string; existing?: Appointment; onClose: () => void; onDone: (day: string) => void }) {
  const { doctors } = useClinic();
  const { user } = useAuth();
  const nav = useNav();
  const { toast } = useOverlay();
  const [patient, setPatient] = useState<PatientSummary | null>(existing?.patient ?? null);
  const [doctor, setDoctor] = useState<string | null>(existing?.doctor.id ?? (doctors.find((d) => d.id === user!.id) ?? (doctors.length === 1 ? doctors[0] : undefined))?.id ?? null);
  const [date, setDate] = useState(existing ? dayOf(existing.starts_at) : day < today() ? today() : day);
  const [time, setTime] = useState(existing ? clockInput(existing.starts_at) : '');
  const [length, setLength] = useState(String(existing?.duration_min ?? 15));
  const [reason, setReason] = useState(existing?.reason ?? '');
  const [error, setError] = useState('');
  const { busy, submit } = useSubmit();
  const go = () => submit(async () => {
    const starts_at = clinicTime(date, time);
    if (!patient) return setError('Choose a patient.');
    if (!doctor) return setError('Choose a doctor.');
    if (!starts_at) return setError('Choose a date and time.');
    const body = { doctor_id: doctor, starts_at, duration_min: Number(length), reason };
    try {
      const a = existing ? await api.reschedule(existing.id, body) : await api.book({ ...body, patient_id: patient.id });
      toast(`${a.patient.full_name} is booked for ${formatDay(date)}, ${formatTime(a.starts_at)}`);
      onDone(date);
      onClose();
    } catch (e) { setError(messageOf(e)); }
  });
  return (
    <Dialog title={existing ? 'Change appointment' : 'Book an appointment'} width={580} onClose={onClose} footer={<Button title={existing ? 'Save changes' : 'Book appointment'} busy={busy} onPress={go} />}>
      {error ? <Banner tone="red">{error}</Banner> : null}
      <PatientPicker value={patient} onChange={existing ? undefined : setPatient} onRegister={() => { onClose(); nav.navigate('PatientForm'); }} />
      <Choice label="Doctor" value={doctor} onChange={setDoctor} options={doctors.map((d) => ({ value: d.id, label: d.full_name }))} />
      <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
        <DateField label="Date" value={date} min={today()} onChange={setDate} />
        <DateField label="Time" mode="time" value={time} onChange={setTime} />
      </Row>
      <Choice label="Length" value={length} onChange={setLength} options={['10', '15', '20', '30', '45', '60'].map((v) => ({ value: v, label: `${v} min` }))} />
      <Input label="Reason (optional)" value={reason} onChangeText={setReason} maxLength={300} />
    </Dialog>
  );
}

export function AppointmentsScreen() {
  const user = useAuth().user!;
  const { doctors } = useClinic();
  const { confirm, toast } = useOverlay();
  const wide = useWide();
  const [day, setDay] = useState(today());
  const [doctor, setDoctor] = useState(user.is_clinician ? user.id : '');
  const [book, setBook] = useState<{ existing?: Appointment } | null>(null);
  const [checkIn, setCheckIn] = useState<Appointment | null>(null);
  const query = useQuery(() => api.appointments(day, doctor), [day, doctor], { pollMs: 60000 });
  const cancel = (a: Appointment) => confirm({
    title: 'Cancel this appointment?', message: `${a.patient.full_name}, ${formatTime(a.starts_at)} with ${a.doctor.full_name}.`, confirm: 'Cancel appointment', cancel: 'Keep it', danger: true, reason: 'Reason',
    run: async (reason) => { await api.cancelAppointment(a.id, reason); toast('Appointment cancelled'); void query.reload(); },
  });
  const missed = (a: Appointment) => confirm({
    title: 'Mark as missed?', message: `${a.patient.full_name} did not come at ${formatTime(a.starts_at)}.`, confirm: 'Mark as missed',
    run: async () => { await api.noShow(a.id); toast('Marked as missed'); void query.reload(); },
  });
  return (
    <Page title="Appointments" subtitle={day === today() ? `Today, ${formatDay(day, true)}` : formatDay(day, true)} onRefresh={query.reload} refreshing={query.refreshing}
      actions={<Button icon={CalendarPlus} title="Book appointment" onPress={() => setBook({})} />}>
      <Columns>
        <Row>
          <IconButton icon={ChevronLeft} label="Previous day" onPress={() => setDay(addDays(day, -1))} />
          <Button small tone={day === today() ? 'primary' : 'secondary'} title="Today" onPress={() => setDay(today())} />
          <IconButton icon={ChevronRight} label="Next day" onPress={() => setDay(addDays(day, 1))} />
          <View style={{ width: 180 }}><DateField label="Go to date" value={day} onChange={(v) => v && setDay(v)} /></View>
        </Row>
        {doctors.length > 1 ? <Choice value={doctor} onChange={setDoctor} options={[{ value: '', label: 'All doctors' }, ...doctors.map((d) => ({ value: d.id, label: d.full_name }))]} /> : null}
      </Columns>
      <Panel flush>
        <Loaded query={query} empty={<Empty title="Nothing booked for this day" action={day >= today() ? <Button icon={CalendarPlus} title="Book appointment" onPress={() => setBook({})} /> : undefined} />}>
          {(list) => list.map((a, i) => {
            const past = Date.parse(a.starts_at) < Date.now();
            const buttons = a.status === 'scheduled' ? (
              <Row>
                {day === today() ? <Button small title="Check in" onPress={() => setCheckIn(a)} /> : null}
                {past ? <Button small tone="quiet" title="Missed" onPress={() => missed(a)} /> : null}
                <Button small tone="quiet" title="Change" onPress={() => setBook({ existing: a })} />
                <Button small tone="danger" title="Cancel" onPress={() => cancel(a)} />
              </Row>
            ) : <AppointmentPill status={a.status} />;
            return (
              <ListRow key={a.id} last={i === list.length - 1}>
                <View style={{ width: 82 }}><T v="strong">{formatTime(a.starts_at)}</T><T v="small" c={color.inkSoft}>{`${a.duration_min} min`}</T></View>
                <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
                  <T v="strong">{a.patient.full_name}</T>
                  <T v="small" c={color.inkSoft}>{[a.reason, a.doctor.full_name, a.cancel_reason].filter(Boolean).join('. ')}</T>
                  {!wide ? <View style={{ alignItems: 'flex-start' }}>{buttons}</View> : null}
                </View>
                {wide ? buttons : null}
              </ListRow>
            );
          })}
        </Loaded>
      </Panel>
      {book ? <BookDialog day={day} existing={book.existing} onClose={() => setBook(null)} onDone={(d) => { if (d === day) void query.reload(); else setDay(d); }} /> : null}
      {checkIn ? <CheckInDialog appointment={checkIn} onClose={() => setCheckIn(null)} onDone={() => void query.reload()} /> : null}
    </Page>
  );
}
