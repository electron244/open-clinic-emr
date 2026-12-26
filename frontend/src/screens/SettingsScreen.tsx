import { Plus } from '@/components/icons';
import { useState } from 'react';
import { View } from 'react-native';

import { api, type StaffInput } from '@/api';
import { ApiError, messageOf } from '@/api/client';
import { Dialog, useOverlay } from '@/components/Overlay';
import { Banner, Button, Choice, Columns, Empty, Fact, Input, ListRow, Loaded, Page, Pager, Panel, Pill, Row, T, Toggle } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useClinic } from '@/context/ClinicContext';
import { useQuery, useSubmit } from '@/hooks/useQuery';
import { color, radius, space } from '@/theme';
import type { Role, Service, User } from '@/types';
import { formatDateTime } from '@/utils/dates';
import { capital, roleName } from '@/utils/labels';
import { formatMoney, moneyInput, parseMoney } from '@/utils/money';

type Tab = 'account' | 'clinic' | 'staff' | 'charges' | 'activity';

export function SettingsScreen() {
  const owner = useAuth().user!.role === 'owner';
  const [tab, setTab] = useState<Tab>(owner ? 'clinic' : 'account');
  return (
    <Page title="Settings">
      {owner ? <Choice value={tab} onChange={setTab} options={[{ value: 'clinic', label: 'Clinic' }, { value: 'staff', label: 'Staff' }, { value: 'charges', label: 'Charges' }, { value: 'activity', label: 'Activity' }, { value: 'account', label: 'My account' }]} /> : null}
      {tab === 'account' ? <AccountTab /> : tab === 'clinic' ? <ClinicTab /> : tab === 'staff' ? <StaffTab /> : tab === 'charges' ? <ChargesTab /> : <ActivityTab />}
    </Page>
  );
}

function AccountTab() {
  const { session, refresh } = useAuth();
  const { toast } = useOverlay();
  const user = session!.user;
  const [pw, setPw] = useState({ current: '', next: '', again: '' });
  const [pwError, setPwError] = useState('');
  const [pin, setPin] = useState({ password: '', pin: '' });
  const [pinError, setPinError] = useState('');
  const { busy, submit } = useSubmit();
  const savePw = () => submit(async () => {
    setPwError('');
    if (pw.next !== pw.again) return setPwError('The two new passwords do not match.');
    try { await api.changePassword(pw.current, pw.next); setPw({ current: '', next: '', again: '' }); toast('Password changed. Other devices were signed out.'); } catch (e) { setPwError(messageOf(e)); }
  });
  const savePin = (value: string) => submit(async () => {
    setPinError('');
    if (value && !/^\d{4,6}$/.test(value)) return setPinError('Use 4 to 6 digits.');
    try { await api.setPin(pin.password, value); await refresh(); setPin({ password: '', pin: '' }); toast(value ? 'PIN set' : 'PIN removed'); } catch (e) { setPinError(messageOf(e)); }
  });
  return (
    <Columns>
      {[
        <Panel key="a" title="Your account"><Fact label="Name" value={user.full_name} strong /><Fact label="Email" value={user.email} /><Fact label="Role" value={roleName[user.role]} /><Fact label="This session ends" value={formatDateTime(session!.expires_at)} /></Panel>,
        <Panel key="b" title="Change password">
          {pwError ? <Banner tone="red">{pwError}</Banner> : null}
          <Input label="Current password" secureTextEntry autoComplete="current-password" value={pw.current} onChangeText={(v) => setPw((x) => ({ ...x, current: v }))} />
          <Input label="New password" secureTextEntry autoComplete="new-password" hint="At least 10 characters." value={pw.next} onChangeText={(v) => setPw((x) => ({ ...x, next: v }))} />
          <Input label="New password again" secureTextEntry autoComplete="new-password" value={pw.again} onChangeText={(v) => setPw((x) => ({ ...x, again: v }))} />
          <Button title="Change password" busy={busy} disabled={!pw.current || !pw.next} onPress={savePw} />
        </Panel>,
        <Panel key="c" title="Screen lock PIN">
          <T c={color.inkSoft}>Locks this screen after 5 minutes without use. The PIN only reopens a screen that is already signed in. It cannot replace your password.</T>
          {pinError ? <Banner tone="red">{pinError}</Banner> : null}
          <Input label="Your password" secureTextEntry autoComplete="off" value={pin.password} onChangeText={(v) => setPin((x) => ({ ...x, password: v }))} />
          <Input label="New PIN" secureTextEntry keyboardType="number-pad" autoComplete="off" maxLength={6} value={pin.pin} onChangeText={(v) => setPin((x) => ({ ...x, pin: v.replace(/\D/g, '') }))} />
          <Row><Button title={session!.has_pin ? 'Change PIN' : 'Set PIN'} busy={busy} disabled={!pin.password || !pin.pin} onPress={() => savePin(pin.pin)} />{session!.has_pin ? <Button tone="danger" title="Remove PIN" disabled={!pin.password || busy} onPress={() => savePin('')} /> : null}</Row>
        </Panel>,
      ]}
    </Columns>
  );
}

function ClinicTab() {
  const { clinic } = useClinic();
  const { refresh } = useAuth();
  const { toast } = useOverlay();
  const [f, setF] = useState({ ...clinic, fee: moneyInput(clinic.default_fee), pct: String(clinic.reception_discount_pct) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const { busy, submit } = useSubmit();
  const bind = (k: 'name' | 'address' | 'phone' | 'email' | 'registration_no' | 'timezone' | 'token_prefix' | 'receipt_footer' | 'fee' | 'pct') => ({ value: f[k], error: errors[k], onChangeText: (v: string) => setF((x) => ({ ...x, [k]: v })) });
  const save = () => submit(async () => {
    const fee = parseMoney(f.fee || '0');
    setErrors({}); setError('');
    if (fee === null) return setErrors({ fee: 'Enter an amount in rupees.' });
    if (!/^\d{1,3}$/.test(f.pct)) return setErrors({ pct: 'Enter a whole number from 0 to 100.' });
    try {
      await api.saveClinic({ name: f.name, address: f.address, phone: f.phone, email: f.email.trim(), registration_no: f.registration_no, timezone: f.timezone.trim(), token_prefix: f.token_prefix.toUpperCase(), receipt_footer: f.receipt_footer, default_fee: fee, reception_discount_pct: Number(f.pct) });
      await refresh();
      toast('Clinic details saved');
    } catch (e) { if (e instanceof ApiError) setErrors(e.fields); setError(messageOf(e)); }
  });
  return (
    <>
      {error ? <Banner tone="red">{error}</Banner> : null}
      <Columns>
        <Panel title="Clinic details"><Input label="Name" {...bind('name')} /><Input label="Address" multiline {...bind('address')} /><Input label="Phone" keyboardType="phone-pad" {...bind('phone')} /><Input label="Email" autoCapitalize="none" keyboardType="email-address" {...bind('email')} /><Input label="Registration number" {...bind('registration_no')} /></Panel>
        <Panel title="Queue and billing">
          <Input label="Letters before each token" maxLength={4} autoCapitalize="characters" hint="Optional. “N” gives N1, N2, N3." {...bind('token_prefix')} />
          <Input label="Usual consultation fee (₹)" keyboardType="decimal-pad" hint="Used when a doctor has no fee of their own." {...bind('fee')} />
          <Input label="Highest discount reception can give" suffix="%" keyboardType="number-pad" {...bind('pct')} />
          <Input label="Line at the bottom of receipts" {...bind('receipt_footer')} />
          <Input label="Time zone" autoCapitalize="none" {...bind('timezone')} />
        </Panel>
      </Columns>
      <Button title="Save clinic details" busy={busy} onPress={save} style={{ alignSelf: 'flex-start' }} />
    </>
  );
}

function StaffTab() {
  const me = useAuth().user!;
  const { reloadLists } = useClinic();
  const { confirm, toast } = useOverlay();
  const query = useQuery(() => api.staff(), []);
  const [edit, setEdit] = useState<{ user?: User } | null>(null);
  const [issued, setIssued] = useState<{ user: User; temporary_password: string } | null>(null);
  const reload = () => { void query.reload(); void reloadLists().catch(() => {}); };
  const reset = (u: User) => confirm({ title: `Give ${u.full_name} a temporary password?`, message: 'Their current password stops working and they are signed out everywhere.', confirm: 'Give temporary password', run: async () => { setIssued(await api.resetPassword(u.id)); } });
  const active = (u: User) => confirm({
    title: u.is_active ? `Remove access for ${u.full_name}?` : `Give access back to ${u.full_name}?`, message: u.is_active ? 'They are signed out at once. Their past records keep their name.' : 'They can sign in with their old password.',
    confirm: u.is_active ? 'Remove access' : 'Give access', danger: u.is_active, run: async () => { await api.updateStaff(u.id, { is_active: !u.is_active }); toast(u.is_active ? 'Access removed' : 'Access given'); reload(); },
  });
  return (
    <>
      <Panel title="Staff" flush action={<Button small icon={Plus} title="Add staff" onPress={() => setEdit({})} />}>
        <Loaded query={query}>
          {(list) => list.map((u, i) => (
            <ListRow key={u.id} last={i === list.length - 1}>
              <Row gap={space.md} style={{ flex: 1 }}>
                <View style={{ flexGrow: 1, flexBasis: 240 }}>
                  <Row><T v="strong">{u.full_name}</T>{!u.is_active ? <Pill text="No access" tone="red" /> : u.must_change_password ? <Pill text="Has not signed in" tone="amber" /> : null}</Row>
                  <T v="small" c={color.inkSoft}>{[roleName[u.role] + (u.role === 'owner' && u.practices ? ', sees patients' : ''), u.specialization, u.email].filter(Boolean).join(', ')}</T>
                </View>
                <Row><Button small tone="quiet" title="Edit" onPress={() => setEdit({ user: u })} />{u.id !== me.id ? <><Button small tone="quiet" title="Reset password" onPress={() => reset(u)} /><Button small tone={u.is_active ? 'danger' : 'secondary'} title={u.is_active ? 'Remove access' : 'Give access'} onPress={() => active(u)} /></> : null}</Row>
              </Row>
            </ListRow>
          ))}
        </Loaded>
      </Panel>
      {edit ? <StaffDialog user={edit.user} onClose={() => setEdit(null)} onDone={(made) => { reload(); if (made) setIssued(made); }} /> : null}
      {issued ? (
        <Dialog title="Temporary password" onClose={() => setIssued(null)} footer={<Button title="I have passed it on" onPress={() => setIssued(null)} />}>
          <T>{`Give this to ${issued.user.full_name} in person. It is shown only once, and they choose their own when they sign in.`}</T>
          <View style={{ backgroundColor: color.blueSoft, padding: space.lg, borderRadius: radius.control, gap: space.xs }}><T v="small" c={color.inkSoft}>{issued.user.email}</T><T v="title" selectable>{issued.temporary_password}</T></View>
        </Dialog>
      ) : null}
    </>
  );
}

function StaffDialog({ user, onClose, onDone }: { user?: User; onClose: () => void; onDone: (made?: { user: User; temporary_password: string }) => void }) {
  const { toast } = useOverlay();
  const { user: me, refresh } = useAuth();
  const [f, setF] = useState({ full_name: user?.full_name ?? '', email: user?.email ?? '', specialization: user?.specialization ?? '', registration_no: user?.registration_no ?? '', fee: user?.fee != null ? moneyInput(user.fee) : '' });
  const [role, setRole] = useState<Role>(user?.role ?? 'receptionist');
  const [practices, setPractices] = useState(user?.practices ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const { busy, submit } = useSubmit();
  const bind = (k: keyof typeof f) => ({ value: f[k], error: errors[k], onChangeText: (v: string) => setF((x) => ({ ...x, [k]: v })) });
  const clinical = role === 'doctor' || (role === 'owner' && practices);
  const go = () => submit(async () => {
    const fee = f.fee ? parseMoney(f.fee) : null;
    setErrors({}); setError('');
    if (f.fee && fee === null) return setErrors({ fee: 'Enter an amount in rupees.' });
    const body: Omit<StaffInput, 'email'> = { full_name: f.full_name, role, practices: role === 'owner' && practices, specialization: f.specialization, registration_no: f.registration_no, fee };
    try {
      if (user) { await api.updateStaff(user.id, body); if (user.id === me!.id) await refresh(); toast('Staff details saved'); onDone(); } else onDone(await api.addStaff({ ...body, email: f.email.trim() }));
      onClose();
    } catch (e) { if (e instanceof ApiError) setErrors(e.fields); setError(messageOf(e)); }
  });
  return (
    <Dialog title={user ? 'Edit staff member' : 'Add a staff member'} onClose={onClose} footer={<Button title={user ? 'Save changes' : 'Add and get password'} busy={busy} onPress={go} />}>
      {error ? <Banner tone="red">{error}</Banner> : null}
      <Input label="Full name" {...bind('full_name')} />
      {user ? null : <Input label="Email" autoCapitalize="none" keyboardType="email-address" {...bind('email')} />}
      <Choice label="Role" value={role} onChange={setRole} options={(['receptionist', 'doctor', 'owner'] as Role[]).map((r) => ({ value: r, label: roleName[r] }))} />
      <T v="small" c={color.inkSoft}>{{ receptionist: 'Registers patients, runs the queue and takes payments. Cannot see clinical notes.', doctor: 'Sees patients, writes notes and prescriptions. Sees money from own visits only.', owner: 'Manages staff, charges and finance.' }[role]}</T>
      {role === 'owner' ? <Toggle label="Also sees patients" hint="Adds a queue and access to clinical records." value={practices} onChange={setPractices} /> : null}
      {clinical ? <><Input label="Specialization (optional)" {...bind('specialization')} /><Input label="Medical registration number (optional)" hint="Printed on prescriptions." {...bind('registration_no')} /><Input label="Consultation fee (₹, optional)" keyboardType="decimal-pad" {...bind('fee')} /></> : null}
    </Dialog>
  );
}

function ChargesTab() {
  const { reloadLists } = useClinic();
  const query = useQuery(() => api.services(true), []);
  const [edit, setEdit] = useState<{ service?: Service } | null>(null);
  return (
    <>
      <Panel title="Services and charges" flush action={<Button small icon={Plus} title="Add service" onPress={() => setEdit({})} />}>
        <Loaded query={query} empty={<Empty title="No services yet" hint="Add what the clinic charges for, such as an ECG or a dressing. They appear as buttons when making a bill." />}>
          {(list) => list.map((s, i) => <ListRow key={s.id} last={i === list.length - 1} label={`Edit ${s.name}`} onPress={() => setEdit({ service: s })}><T v="strong" style={{ flex: 1 }}>{s.name}</T>{!s.is_active ? <Pill text="Not offered" /> : null}<T v="strong">{formatMoney(s.price)}</T></ListRow>)}
        </Loaded>
      </Panel>
      {edit ? <ServiceDialog service={edit.service} onClose={() => setEdit(null)} onDone={() => { void query.reload(); void reloadLists().catch(() => {}); }} /> : null}
    </>
  );
}

function ServiceDialog({ service, onClose, onDone }: { service?: Service; onClose: () => void; onDone: () => void }) {
  const { toast } = useOverlay();
  const [name, setName] = useState(service?.name ?? '');
  const [price, setPrice] = useState(service ? moneyInput(service.price) : '');
  const [active, setActive] = useState(service?.is_active ?? true);
  const [error, setError] = useState('');
  const { busy, submit } = useSubmit();
  const go = () => submit(async () => {
    const value = parseMoney(price);
    if (value === null) return setError('Enter the price in rupees.');
    try { await api.saveService({ name, price: value, is_active: active }, service?.id); toast('Service saved'); onDone(); onClose(); } catch (e) { setError(messageOf(e)); }
  });
  return (
    <Dialog title={service ? 'Edit service' : 'Add a service'} width={440} onClose={onClose} footer={<Button title="Save service" busy={busy} onPress={go} />}>
      {error ? <Banner tone="red">{error}</Banner> : null}
      <Input label="Name" value={name} onChangeText={setName} /><Input label="Price (₹)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" hint={service ? 'Bills already made keep their old price.' : undefined} />
      {service ? <Toggle label="Offered now" value={active} onChange={setActive} /> : null}
    </Dialog>
  );
}

const verbs: Record<string, string> = {
  'auth.signed_in': 'signed in', 'auth.locked_out': 'was locked out after wrong passwords', 'auth.password_changed': 'changed their password', 'clinic.created': 'created the clinic', 'clinic.updated': 'changed clinic details',
  'staff.added': 'added a staff member', 'staff.updated': 'changed a staff member', 'staff.password_reset': 'reset a password', 'service.added': 'added a service', 'service.updated': 'changed a service',
  'patient.registered': 'registered a patient', 'patient.updated': 'changed patient details', 'patient.archived': 'archived a patient', 'patient.restored': 'restored a patient', 'clinical.viewed': 'opened a patient’s clinical history',
  'queue.checked_in': 'checked in a patient', 'queue.called': 'called a patient', 'queue.returned': 'put a patient back in the queue', 'queue.reassigned': 'moved a patient to another doctor', 'queue.priority_changed': 'changed priority', 'queue.cancelled': 'cancelled a visit',
  'appointment.booked': 'booked an appointment', 'appointment.changed': 'changed an appointment', 'appointment.cancelled': 'cancelled an appointment', 'appointment.no_show': 'marked an appointment as missed',
  'consultation.viewed': 'opened a consultation', 'consultation.saved': 'saved a consultation draft', 'consultation.completed': 'completed a consultation', 'consultation.amended': 'amended a consultation',
  'invoice.created': 'made a bill', 'invoice.voided': 'voided a bill', 'payment.recorded': 'recorded a payment', 'payment.voided': 'voided a payment', 'expense.recorded': 'added an expense', 'expense.voided': 'voided an expense', 'asset.added': 'added equipment', 'asset.updated': 'changed equipment',
};
function ActivityTab() {
  const [page, setPage] = useState(1);
  const query = useQuery(() => api.audit(page), [page]);
  const describe = (d: Record<string, unknown>) => Object.entries(d).filter(([, v]) => v !== null && v !== 0 && !(Array.isArray(v) && !v.length)).map(([k, v]) => {
    const money = ['amount', 'total', 'price', 'old_price', 'discount'].includes(k);
    return `${capital(k).toLowerCase()} ${money ? formatMoney(Number(v)) : Array.isArray(v) ? v.map((x) => capital(String(x)).toLowerCase()).join(', ') : String(v)}`;
  }).join('; ');
  return (
    <Panel title="Activity" flush>
      <Loaded query={query} empty={<Empty title="Nothing recorded yet" />}>
        {(d) => <>{d.items.map((e, i) => <ListRow key={e.id} last={i === d.items.length - 1}><View style={{ flex: 1 }}><T>{`${e.actor ?? 'System'} ${verbs[e.action] ?? e.action}`}</T>{describe(e.detail) ? <T v="small" c={color.inkSoft}>{describe(e.detail)}</T> : null}</View><T v="small" c={color.inkSoft}>{formatDateTime(e.created_at)}</T></ListRow>)}<Pager page={d.page} pageSize={d.page_size} total={d.total} onChange={setPage} /></>}
      </Loaded>
    </Panel>
  );
}
