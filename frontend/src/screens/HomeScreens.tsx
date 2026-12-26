import { CalendarPlus, TicketPlus, UserPlus } from '@/components/icons';
import React, { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/api';
import { AppointmentPill, useNav } from '@/components/records';
import { CheckInDialog, EditVisitDialog, NowServing, QUEUE_POLL_MS, RefreshNote, VisitRow, useQueueActions } from '@/components/queue';
import { Token } from '@/components/Token';
import { Button, Columns, Empty, ListRow, Loaded, Page, Panel, Pill, Row, T, useWide } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useClinic } from '@/context/ClinicContext';
import { useQuery } from '@/hooks/useQuery';
import { color, space } from '@/theme';
import type { Appointment, Dashboard, Visit } from '@/types';
import { formatDay, formatTime, today } from '@/utils/dates';
import { formatMoney } from '@/utils/money';

/** A plain strip of figures; every one is counted from saved records. */
function Figures({ items }: { items: [string, string | number][] }) {
  const wide = useWide();
  return (
    <Panel flush>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {items.map(([label, value]) => (
          <View key={label} style={{ flexGrow: 1, flexBasis: wide ? 0 : '45%', paddingHorizontal: space.lg, paddingVertical: space.md }}>
            <T v="small" c={color.inkSoft}>{label}</T><T v="title">{String(value)}</T>
          </View>
        ))}
      </View>
    </Panel>
  );
}

function Appointments({ query, onCheckIn }: { query: ReturnType<typeof useQuery<Appointment[]>>; onCheckIn: (a: Appointment) => void }) {
  const nav = useNav();
  return (
    <Panel title="Appointments today" flush action={<Button small tone="quiet" title="Open calendar" onPress={() => nav.navigate('Appointments')} />}>
      <Loaded query={query} rows={2} empty={<Empty title="No appointments today" />}>
        {(list) => list.map((a, i) => (
          <ListRow key={a.id} last={i === list.length - 1}>
            <T v="strong" style={{ width: 78 }}>{formatTime(a.starts_at)}</T>
            <View style={{ flex: 1, minWidth: 0 }}><T v="strong">{a.patient.full_name}</T><T v="small" c={color.inkSoft}>{a.doctor.full_name}</T></View>
            {a.status === 'scheduled' ? <Button small tone="secondary" title="Check in" onPress={() => onCheckIn(a)} /> : <AppointmentPill status={a.status} />}
          </ListRow>
        ))}
      </Loaded>
    </Panel>
  );
}

function useToday(doctorId?: string) {
  const queue = useQuery(() => api.queue({ doctor_id: doctorId }), [doctorId], { pollMs: QUEUE_POLL_MS });
  const appointments = useQuery(() => api.appointments(today(), doctorId), [doctorId], { pollMs: 60000 });
  const figures = useQuery(() => api.dashboard(), [], { pollMs: 30000 });
  const reload = () => { void queue.reload(); void appointments.reload(); void figures.reload(); };
  return { queue, appointments, figures, reload, refreshing: queue.refreshing };
}

function WaitingPanel({ data, actions, title = 'Waiting', onEdit, onCheckIn }: {
  data: ReturnType<typeof useToday>; actions: ReturnType<typeof useQueueActions>; title?: string; onEdit?: (v: Visit) => void; onCheckIn: () => void;
}) {
  const nav = useNav();
  return (
    <Panel title={title} flush action={<Button small tone="quiet" title="Open full queue" onPress={() => nav.navigate('Queue')} />}>
      <Loaded query={data.queue}>
        {(all) => {
          const waiting = all.filter((v) => v.status === 'waiting');
          if (!waiting.length) return <Empty title="Nobody is waiting" action={<Button tone="secondary" icon={TicketPlus} title="Check in a patient" onPress={onCheckIn} />} />;
          return waiting.map((v, i) => <VisitRow key={v.id} v={v} compact last={i === waiting.length - 1} actions={actions} onEdit={onEdit} />);
        }}
      </Loaded>
      <View style={{ paddingHorizontal: space.lg, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: color.line }}><RefreshNote updatedAt={data.queue.updatedAt} /></View>
    </Panel>
  );
}

type Open = { kind: 'checkin'; appointment?: Appointment } | { kind: 'edit'; visit: Visit } | null;
function Dialogs({ open, close, data, actions }: { open: Open; close: () => void; data: ReturnType<typeof useToday>; actions: ReturnType<typeof useQueueActions> }) {
  if (!open) return null;
  if (open.kind === 'edit') return <EditVisitDialog visit={open.visit} onClose={close} reload={data.reload} onCancelVisit={() => actions.cancel(open.visit)} />;
  return <CheckInDialog appointment={open.appointment} onClose={close} onDone={data.reload} />;
}

export function DoctorHomeScreen() {
  const user = useAuth().user!;
  const data = useToday(user.id);
  const actions = useQueueActions(data.reload);
  const [open, setOpen] = useState<Open>(null);
  const visits = data.queue.data ?? [];
  const d: Dashboard | undefined = data.figures.data;
  return (
    <Page title="Your clinic today" subtitle={formatDay(today(), true)} onRefresh={data.reload} refreshing={data.refreshing}
      actions={<Button tone="secondary" icon={TicketPlus} title="Check in" onPress={() => setOpen({ kind: 'checkin' })} />}>
      <Columns ratio={[1.7, 1]}>
        {[
          <React.Fragment key="a">
            <NowServing title="With you now" doctorId={user.id} actions={actions} visit={visits.find((v) => v.status === 'in_consultation')} nextUp={visits.find((v) => v.position === 1)} />
            <WaitingPanel data={data} actions={actions} title="Waiting for you" onCheckIn={() => setOpen({ kind: 'checkin' })} />
          </React.Fragment>,
          <React.Fragment key="b">
            <Figures items={[['Seen today', visits.filter((v) => v.status === 'completed').length], ['Your collections today', d ? formatMoney(d.collected_today) : '–']]} />
            <Appointments query={data.appointments} onCheckIn={(appointment) => setOpen({ kind: 'checkin', appointment })} />
          </React.Fragment>,
        ]}
      </Columns>
      <Dialogs open={open} close={() => setOpen(null)} data={data} actions={actions} />
    </Page>
  );
}

function DoctorsNow({ visits, actions }: { visits: Visit[]; actions: ReturnType<typeof useQueueActions> }) {
  const { doctors } = useClinic();
  return (
    <Panel title="Doctors now" flush>
      {doctors.length ? doctors.map((d, i) => {
        const now = visits.find((v) => v.doctor.id === d.id && v.status === 'in_consultation');
        const next = visits.find((v) => v.doctor.id === d.id && v.position === 1);
        const count = visits.filter((v) => v.doctor.id === d.id && v.status === 'waiting').length;
        return (
          <ListRow key={d.id} last={i === doctors.length - 1}>
            <Token value={now?.token ?? '–'} active={!!now} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T v="strong">{d.full_name}</T>
              <T v="small" c={color.inkSoft}>{`${now ? `With ${now.patient.full_name}` : 'Free'}, ${count} waiting`}</T>
            </View>
            {!now && next ? <Button small title={`Call ${next.token}`} disabled={actions.busy} onPress={() => actions.callNext(d.id)} /> : null}
          </ListRow>
        );
      }) : <Empty title="No doctors yet" hint="The clinic owner can add doctors in Settings." />}
    </Panel>
  );
}

export function ReceptionistHomeScreen() {
  const nav = useNav();
  const data = useToday();
  const actions = useQueueActions(data.reload);
  const [open, setOpen] = useState<Open>(null);
  const d = data.figures.data;
  return (
    <Page title="Front desk" subtitle={formatDay(today(), true)} onRefresh={data.reload} refreshing={data.refreshing} actions={
      <>
        <Button icon={TicketPlus} title="Check in" onPress={() => setOpen({ kind: 'checkin' })} />
        <Button tone="secondary" icon={UserPlus} title="Register patient" onPress={() => nav.navigate('PatientForm')} />
        <Button tone="secondary" icon={CalendarPlus} title="Book" onPress={() => nav.navigate('Appointments')} />
      </>}>
      <Columns ratio={[1.7, 1]}>
        {[
          <WaitingPanel key="a" data={data} actions={actions} onEdit={(visit) => setOpen({ kind: 'edit', visit })} onCheckIn={() => setOpen({ kind: 'checkin' })} />,
          <React.Fragment key="b">
            <DoctorsNow visits={data.queue.data ?? []} actions={actions} />
            <Figures items={[['Seen today', d?.completed ?? '–'], ['Collected today', d ? formatMoney(d.collected_today) : '–']]} />
            <Appointments query={data.appointments} onCheckIn={(appointment) => setOpen({ kind: 'checkin', appointment })} />
          </React.Fragment>,
        ]}
      </Columns>
      <Dialogs open={open} close={() => setOpen(null)} data={data} actions={actions} />
    </Page>
  );
}

export function OwnerHomeScreen() {
  const nav = useNav();
  const data = useToday();
  const actions = useQueueActions(data.reload);
  const { doctors, services } = useClinic();
  const [open, setOpen] = useState<Open>(null);
  const d = data.figures.data;
  return (
    <Page title="Clinic today" subtitle={formatDay(today(), true)} onRefresh={data.reload} refreshing={data.refreshing}
      actions={<Button tone="secondary" title="Open finance" onPress={() => nav.navigate('Finance')} />}>
      {d ? <Figures items={[['Waiting', d.waiting], ['Seen today', d.completed], ['Registered patients', d.patients], ['Collected today', formatMoney(d.collected_today)], ['Outstanding bills', formatMoney(d.outstanding)]]} /> : null}
      {d && (!doctors.length || !services.length) ? (
        <Panel title="Finish setting up">
          <Row>{!doctors.length ? <Pill text="No doctors added" tone="amber" /> : null}{!services.length ? <Pill text="No services priced" tone="amber" /> : null}</Row>
          <Button title="Open settings" style={{ alignSelf: 'flex-start' }} onPress={() => nav.navigate('Settings')} />
        </Panel>
      ) : null}
      <Columns ratio={[1.7, 1]}>
        {[
          <WaitingPanel key="a" data={data} actions={actions} onEdit={(visit) => setOpen({ kind: 'edit', visit })} onCheckIn={() => setOpen({ kind: 'checkin' })} />,
          <React.Fragment key="b">
            <DoctorsNow visits={data.queue.data ?? []} actions={actions} />
            <Appointments query={data.appointments} onCheckIn={(appointment) => setOpen({ kind: 'checkin', appointment })} />
          </React.Fragment>,
        ]}
      </Columns>
      <Dialogs open={open} close={() => setOpen(null)} data={data} actions={actions} />
    </Page>
  );
}
