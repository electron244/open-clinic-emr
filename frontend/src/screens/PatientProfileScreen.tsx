import { Archive, Pencil, ReceiptText, TicketPlus } from '@/components/icons';
import React, { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/api';
import { useOverlay } from '@/components/Overlay';
import { CheckInDialog } from '@/components/queue';
import { AppointmentPill, InvoiceRow, VisitPill, useNav } from '@/components/records';
import { Banner, Button, Columns, Empty, Fact, ListRow, Loaded, Page, Panel, Row, T } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useQuery } from '@/hooks/useQuery';
import type { ScreenProps } from '@/navigation/types';
import { color, space } from '@/theme';
import type { Vitals } from '@/types';
import { age, dayOf, formatDateTime, formatDay } from '@/utils/dates';
import { sexName } from '@/utils/labels';

export function vitalsText(v: Vitals): string {
  return [
    v.bp_systolic && `BP ${v.bp_systolic}/${v.bp_diastolic} mmHg`, v.pulse && `pulse ${v.pulse} bpm`, v.temperature && `temp ${v.temperature} °${v.temperature_unit}`,
    v.spo2 && `SpO2 ${v.spo2}%`, v.respiratory_rate && `resp ${v.respiratory_rate}/min`,
    v.glucose && `glucose ${v.glucose} ${v.glucose_unit}${v.glucose_context ? ` (${v.glucose_context.replace('_', ' ')})` : ''}`,
    v.weight_kg && `weight ${v.weight_kg} kg`, v.height_cm && `height ${v.height_cm} cm`,
  ].filter(Boolean).join(', ');
}

export function PatientProfileScreen({ route }: ScreenProps<'Patient'>) {
  const { id } = route.params;
  const user = useAuth().user!;
  const nav = useNav();
  const { confirm, toast } = useOverlay();
  const [checkIn, setCheckIn] = useState(false);
  const query = useQuery(() => api.patient(id), [id]);
  const visits = useQuery(() => api.patientVisits(id), [id]);
  const history = useQuery(() => api.patientHistory(id), [id], { enabled: user.is_clinician });
  const bills = useQuery(() => api.invoices({ patient_id: id }), [id]);
  const p = query.data;
  if (!p) return <Page title="Patient" narrow><Panel flush><Loaded query={query}>{() => null}</Loaded></Panel></Page>;
  const reload = () => [query, visits, bills, ...(user.is_clinician ? [history] : [])].forEach((q) => void q.reload());

  const archive = () => confirm({
    title: `Archive ${p.full_name}?`, message: 'The record leaves the patient list and cannot be checked in. Nothing is deleted, and it can be restored.', confirm: 'Archive patient', danger: true, reason: 'Reason',
    run: async (reason) => { query.setData(await api.archivePatient(id, reason)); toast('Patient archived'); },
  });
  const restore = async () => { try { query.setData(await api.restorePatient(id)); toast('Patient restored'); } catch { toast('Could not restore this patient. Try again.', 'error'); } };

  const admin = (
    <Panel title="Details" action={!p.archived_at ? <Button small tone="quiet" icon={Pencil} title="Edit" onPress={() => nav.navigate('PatientForm', { id })} /> : undefined}>
      <Row gap={space.lg} style={{ alignItems: 'flex-start' }}>
        <Fact cell label="Phone" value={p.phone} strong /><Fact cell label="Date of birth" value={formatDay(p.date_of_birth)} />
        <Fact cell label="Email" value={p.email} /><Fact cell label="Address" value={p.address} />
        <Fact cell label="Emergency contact" value={[p.emergency_name, p.emergency_phone].filter(Boolean).join(', ')} /><Fact cell label="Registered" value={formatDay(dayOf(p.created_at))} />
      </Row>
    </Panel>
  );
  return (
    <Page title={p.full_name} subtitle={`${p.code}, ${sexName[p.sex].toLowerCase()}, ${age(p.date_of_birth)}`} onRefresh={reload} refreshing={query.refreshing} actions={p.archived_at ? undefined : (
      <>
        <Button icon={TicketPlus} title="Check in" onPress={() => setCheckIn(true)} />
        <Button tone="secondary" icon={ReceiptText} title="New bill" onPress={() => nav.navigate('NewInvoice', { patientId: id })} />
        {user.role !== 'receptionist' ? <Button tone="danger" icon={Archive} title="Archive" onPress={archive} /> : null}
      </>)}>
      {p.archived_at ? <Banner action={user.role !== 'receptionist' ? <Button small tone="secondary" title="Restore" onPress={() => void restore()} /> : undefined}>{`Archived on ${formatDay(dayOf(p.archived_at))}.`}</Banner> : null}
      {p.clinical?.allergies ? <Banner tone="red">{`Allergies: ${p.clinical.allergies}`}</Banner> : null}
      <Columns ratio={[1.4, 1]}>
        {[
          <React.Fragment key="a">
            {p.clinical ? (
              <>
                <Panel title="Medical background">
                  <Row gap={space.lg} style={{ alignItems: 'flex-start' }}>
                    <Fact cell label="Long-term conditions" value={p.clinical.chronic_conditions} strong /><Fact cell label="Blood group" value={p.clinical.blood_group} strong />
                    <Fact cell label="Medical history" value={p.clinical.medical_history} />
                  </Row>
                </Panel>
                <Panel title="Consultations" flush>
                  <Loaded query={history} empty={<Empty title="No consultations recorded" />}>
                    {(list) => list.map((c, i) => (
                      <ListRow key={c.id} last={i === list.length - 1} label={`Open consultation of ${formatDateTime(c.started_at)}`} onPress={() => nav.navigate('Consultation', { id: c.id })}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <T v="strong">{c.chief_complaint || 'No complaint recorded'}</T>
                          <T v="small" c={color.inkSoft}>{`${formatDateTime(c.started_at)}, ${c.doctor}${c.status === 'draft' ? ', still being written' : ''}`}</T>
                          {c.assessment ? <T>{c.assessment}</T> : null}
                          {vitalsText(c.vitals) ? <T v="small" c={color.inkSoft}>{vitalsText(c.vitals)}</T> : null}
                          {c.medicines.length ? <T v="small" c={color.inkSoft}>{`Prescribed: ${c.medicines.join(', ')}`}</T> : null}
                          {c.follow_up_date ? <T v="small" c={color.inkSoft}>{`Follow-up ${formatDay(c.follow_up_date)}`}</T> : null}
                        </View>
                      </ListRow>
                    ))}
                  </Loaded>
                </Panel>
              </>
            ) : admin}
            {!p.clinical ? <Bills query={bills} /> : null}
          </React.Fragment>,
          <React.Fragment key="b">
            {p.clinical ? admin : null}
            <Panel title="Visits and appointments" flush>
              <Loaded query={visits} rows={2}>
                {(d) => {
                  const rows = [
                    ...d.appointments.filter((a) => a.status !== 'checked_in' && a.status !== 'completed').map((a) => ({ id: a.id, at: a.starts_at, title: formatDateTime(a.starts_at), sub: `Appointment, ${a.doctor}`, pill: <AppointmentPill status={a.status} /> })),
                    ...d.visits.map((v) => ({ id: v.id, at: v.date, title: `${formatDay(v.date)}, token ${v.token}`, sub: [v.reason, v.doctor].filter(Boolean).join(', '), pill: <VisitPill status={v.status} /> })),
                  ].sort((a, b) => b.at.localeCompare(a.at));
                  if (!rows.length) return <Empty title="No visits yet" />;
                  return rows.map((r, i) => <ListRow key={r.id} last={i === rows.length - 1}><View style={{ flex: 1 }}><T v="strong">{r.title}</T><T v="small" c={color.inkSoft}>{r.sub}</T></View>{r.pill}</ListRow>);
                }}
              </Loaded>
            </Panel>
            {p.clinical ? <Bills query={bills} /> : null}
          </React.Fragment>,
        ]}
      </Columns>
      {checkIn ? <CheckInDialog patient={p} onClose={() => setCheckIn(false)} onDone={() => void visits.reload()} /> : null}
    </Page>
  );
}

function Bills({ query }: { query: ReturnType<typeof useQuery<Awaited<ReturnType<typeof api.invoices>>>> }) {
  return (
    <Panel title="Bills" flush>
      <Loaded query={query} rows={2} empty={<Empty title="No bills" />}>{(d) => d.items.map((i, n) => <InvoiceRow key={i.id} i={i} last={n === d.items.length - 1} />)}</Loaded>
    </Panel>
  );
}
