/** Record rows and status pills used on more than one screen. */
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { View } from 'react-native';

import type { Routes } from '@/navigation/types';
import { color, space } from '@/theme';
import type { AppointmentStatus, InvoiceStatus, InvoiceSummary, PatientSummary, VisitStatus } from '@/types';
import { age, dayOf, formatDay } from '@/utils/dates';
import { appointmentStatus, invoiceStatus, sexName, visitStatus } from '@/utils/labels';
import { formatMoney } from '@/utils/money';

import { ListRow, Pill, T, type PillTone } from './ui';

export const useNav = () => useNavigation<NativeStackNavigationProp<Routes>>();

const visitTone: Record<VisitStatus, PillTone> = { waiting: 'amber', in_consultation: 'teal', completed: 'grey', cancelled: 'red' };
const invoiceTone: Record<InvoiceStatus, PillTone> = { pending: 'amber', partially_paid: 'blue', paid: 'teal', void: 'red' };
const apptTone: Record<AppointmentStatus, PillTone> = { scheduled: 'blue', checked_in: 'teal', completed: 'grey', cancelled: 'red', no_show: 'red' };
export const VisitPill = ({ status }: { status: VisitStatus }) => <Pill text={visitStatus[status]} tone={visitTone[status]} />;
export const InvoicePill = ({ status }: { status: InvoiceStatus }) => <Pill text={invoiceStatus[status]} tone={invoiceTone[status]} />;
export const AppointmentPill = ({ status }: { status: AppointmentStatus }) => <Pill text={appointmentStatus[status]} tone={apptTone[status]} />;

export function PatientRow({ p, last }: { p: PatientSummary; last?: boolean }) {
  const nav = useNav();
  return (
    <ListRow last={last} label={`Open ${p.full_name}`} onPress={() => nav.navigate('Patient', { id: p.id })}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="strong">{p.full_name}</T>
        <T v="small" c={color.inkSoft}>{`${p.code}, ${sexName[p.sex].toLowerCase()}, ${age(p.date_of_birth)}`}</T>
      </View>
      <T v="small" c={color.inkSoft}>{p.phone}</T>
    </ListRow>
  );
}
export function InvoiceRow({ i, last }: { i: InvoiceSummary; last?: boolean }) {
  const nav = useNav();
  return (
    <ListRow last={last} label={`Open bill ${i.number}`} onPress={() => nav.navigate('Invoice', { id: i.id })}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="strong">{i.patient.full_name}</T>
        <T v="small" c={color.inkSoft}>{`${i.number}, ${formatDay(dayOf(i.created_at))}`}</T>
      </View>
      <View style={{ alignItems: 'flex-end', gap: space.xs }}>
        <T v="strong">{formatMoney(i.total)}</T>
        {i.balance && i.paid ? <T v="small" c={color.inkSoft}>{`${formatMoney(i.balance)} due`}</T> : null}
        <View style={{ alignSelf: 'flex-end' }}><InvoicePill status={i.status} /></View>
      </View>
    </ListRow>
  );
}
