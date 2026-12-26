import { Banknote, Plus, Printer, ReceiptText, Trash2 } from '@/components/icons';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';

import { api } from '@/api';
import { ApiError, messageOf } from '@/api/client';
import { Dialog, useOverlay } from '@/components/Overlay';
import { PatientPicker } from '@/components/PatientPicker';
import { InvoicePill, InvoiceRow, useNav } from '@/components/records';
import { Banner, Button, Choice, Columns, Empty, IconButton, Input, ListRow, Loaded, Page, Pager, Panel, Pill, Row, SearchBox, T } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useClinic } from '@/context/ClinicContext';
import { printOrShare } from '@/documents/print';
import { receiptHtml } from '@/documents/templates';
import { useDebounced, useQuery, useSubmit } from '@/hooks/useQuery';
import type { ScreenProps } from '@/navigation/types';
import { color, space } from '@/theme';
import type { Invoice, PatientSummary, PayMethod } from '@/types';
import { formatDateTime } from '@/utils/dates';
import { methodName, newKey } from '@/utils/labels';
import { formatMoney, moneyInput, parseMoney } from '@/utils/money';

type Filter = '' | 'unpaid' | 'pending' | 'partially_paid' | 'paid' | 'void';

export function BillingScreen() {
  const nav = useNav();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<Filter>('');
  const [page, setPage] = useState(1);
  const term = useDebounced(q);
  const query = useQuery(() => api.invoices({ q: term, status, page }), [term, status, page]);
  const add = <Button icon={Plus} title="New bill" onPress={() => nav.navigate('NewInvoice')} />;
  return (
    <Page title="Billing" subtitle={query.data ? `${query.data.total} ${query.data.total === 1 ? 'bill' : 'bills'}` : ' '} onRefresh={query.reload} refreshing={query.refreshing} actions={add}>
      <Row gap={space.md}>
        <SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search by patient, phone or bill number" />
        <Choice value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={[{ value: '', label: 'All' }, { value: 'unpaid', label: 'Money due' }, { value: 'partially_paid', label: 'Partly paid' }, { value: 'paid', label: 'Paid' }, { value: 'void', label: 'Void' }]} />
      </Row>
      <Panel flush>
        <Loaded query={query} rows={6} empty={term || status ? <Empty title="No bills match" /> : <Empty title="No bills yet" hint="Bills made from a visit appear here." action={add} />}>
          {(d) => <>{d.items.map((i, n) => <InvoiceRow key={i.id} i={i} last={n === d.items.length - 1} />)}<Pager page={d.page} pageSize={d.page_size} total={d.total} onChange={setPage} /></>}
        </Loaded>
      </Panel>
    </Page>
  );
}

interface Line { id: number; service_id?: string; description: string; price: string; quantity: string }

export function NewInvoiceScreen({ route, navigation }: ScreenProps<'NewInvoice'>) {
  const { patientId, visitId } = route.params ?? {};
  const { clinic, services, doctors } = useClinic();
  const user = useAuth().user!;
  const { toast } = useOverlay();
  const [patient, setPatient] = useState<PatientSummary | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const nextId = useRef(1);
  const key = useRef(newKey());
  const { busy, submit } = useSubmit();
  const preset = useQuery(() => api.patient(patientId!), [patientId], { enabled: !!patientId });
  useEffect(() => { if (preset.data) setPatient(preset.data); }, [preset.data]);

  const add = (l: Omit<Line, 'id' | 'quantity'>) => setLines((x) => [...x, { ...l, id: nextId.current++, quantity: '1' }]);
  const change = (id: number, patch: Partial<Line>) => setLines((x) => x.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const amounts = lines.map((l) => { const p = parseMoney(l.price); return p === null || !/^[1-9]\d{0,2}$/.test(l.quantity) ? null : p * Number(l.quantity); });
  const subtotal = amounts.reduce<number>((a, b) => a + (b ?? 0), 0);
  const off = discount ? parseMoney(discount) : 0;

  const save = () => submit(async () => {
    setError('');
    if (!patient) return setError('Choose a patient.');
    if (!lines.length) return setError('Add at least one item.');
    if (amounts.includes(null) || lines.some((l) => l.description.trim().length < 2)) return setError('Every item needs a description, a quantity and a price.');
    if (off === null) return setError('Enter the discount as an amount in rupees.');
    try {
      const inv = await api.createInvoice({
        patient_id: patient.id, visit_id: visitId, discount: off, discount_reason: reason, idempotency_key: key.current,
        items: lines.map((l) => (l.service_id ? { service_id: l.service_id, quantity: Number(l.quantity) } : { description: l.description, unit_price: parseMoney(l.price)!, quantity: Number(l.quantity) })),
      });
      toast(`Bill ${inv.number} made`);
      navigation.replace('Invoice', { id: inv.id });
    } catch (e) { setError(messageOf(e)); }
  });

  return (
    <Page title="New bill" subtitle={visitId ? 'For a visit' : undefined} footer={
      <Row style={{ justifyContent: 'space-between' }}>
        <View><T v="small" c={color.inkSoft}>Total before saving</T><T v="title">{formatMoney(Math.max(0, subtotal - (off ?? 0)))}</T></View>
        <Row><Button tone="quiet" title="Go back" onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Billing'))} /><Button title="Make bill" busy={busy} onPress={save} /></Row>
      </Row>}>
      {error ? <Banner tone="red">{error}</Banner> : null}
      {preset.error ? <Banner tone="red">{preset.error}</Banner> : null}
      <Columns ratio={[1.6, 1]}>
        {[
          <React.Fragment key="a">
            <Panel title="Patient"><PatientPicker value={patient} onChange={visitId ? undefined : setPatient} /></Panel>
            <Panel title="Items" flush>
              {!lines.length ? <Empty title="Nothing on this bill yet" hint="Choose from the clinic's charges, or add an item of your own." /> : lines.map((l, n) => (
                <ListRow key={l.id} last={n === lines.length - 1}>
                  <Row gap={space.md} style={{ flex: 1, alignItems: 'flex-end' }}>
                    {l.service_id ? <View style={{ flexGrow: 1, flexBasis: 180, minHeight: 44, justifyContent: 'center' }}><T v="strong">{l.description}</T><T v="small" c={color.inkSoft}>{`${formatMoney(parseMoney(l.price)!)} each, set by the clinic`}</T></View>
                      : <><Input label="Description" value={l.description} onChangeText={(v) => change(l.id, { description: v })} boxStyle={{ flexBasis: 180 }} /><Input label="Price (₹)" value={l.price} onChangeText={(v) => change(l.id, { price: v })} keyboardType="decimal-pad" boxStyle={{ flexGrow: 0, width: 110 }} /></>}
                    <Input label="Quantity" value={l.quantity} onChangeText={(v) => change(l.id, { quantity: v.replace(/\D/g, '') })} keyboardType="number-pad" boxStyle={{ flexGrow: 0, width: 80 }} />
                    <View style={{ width: 90, minHeight: 44, justifyContent: 'center' }}><T v="strong" style={{ textAlign: 'right' }}>{amounts[n] === null ? '–' : formatMoney(amounts[n]!)}</T></View>
                  </Row>
                  <IconButton icon={Trash2} c={color.red} label={`Remove ${l.description || 'item'}`} onPress={() => setLines((x) => x.filter((y) => y.id !== l.id))} />
                </ListRow>
              ))}
            </Panel>
          </React.Fragment>,
          <React.Fragment key="b">
            <Panel title="Add a charge">
              <Row>
                {doctors.filter((d) => (d.fee ?? clinic.default_fee) > 0 && (user.role !== 'doctor' || d.id === user.id)).map((d) => <Button key={d.id} small tone="secondary" title={`Consultation, ${d.full_name}`} onPress={() => add({ description: `Consultation, ${d.full_name}`, price: moneyInput(d.fee ?? clinic.default_fee) })} />)}
                {services.map((s) => <Button key={s.id} small tone="secondary" title={`${s.name}, ${formatMoney(s.price)}`} onPress={() => add({ service_id: s.id, description: s.name, price: moneyInput(s.price) })} />)}
                <Button small tone="quiet" icon={Plus} title="Other item" onPress={() => add({ description: '', price: '' })} />
              </Row>
            </Panel>
            <Panel title="Discount">
              <Input label="Amount (₹)" value={discount} onChangeText={setDiscount} keyboardType="decimal-pad" hint={user.role === 'receptionist' ? `Reception can give up to ${clinic.reception_discount_pct}%.` : undefined} />
              {discount ? <Input label="Reason" value={reason} onChangeText={setReason} maxLength={300} /> : null}
            </Panel>
          </React.Fragment>,
        ]}
      </Columns>
    </Page>
  );
}

function PayDialog({ inv, onClose, onDone }: { inv: Invoice; onClose: () => void; onDone: (i: Invoice) => void }) {
  const { toast } = useOverlay();
  const [amount, setAmount] = useState(moneyInput(inv.balance));
  const [method, setMethod] = useState<PayMethod>('cash');
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const key = useRef(newKey()); // one key per dialog: retrying after a dropped connection cannot charge twice
  const { busy, submit } = useSubmit();
  const go = () => submit(async () => {
    const value = parseMoney(amount);
    if (!value) return setError('Enter an amount in rupees.');
    if (value > inv.balance) return setError(`Only ${formatMoney(inv.balance)} is due.`);
    try {
      const next = await api.pay(inv.id, { amount: value, method, reference, idempotency_key: key.current });
      toast(`${formatMoney(value)} recorded`);
      onDone(next);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'key_reused') { onDone(await api.invoice(inv.id).catch(() => inv)); key.current = newKey(); setError('Your first attempt had already been saved. Check the payments on this bill before recording another.'); } else setError(messageOf(e));
    }
  });
  return (
    <Dialog title="Record a payment" onClose={onClose} width={460} footer={<Button title="Record payment" icon={Banknote} busy={busy} onPress={go} />}>
      {error ? <Banner tone="red">{error}</Banner> : null}
      <T>{`${formatMoney(inv.balance)} is due on ${inv.number}.`}</T>
      <Input label="Amount received (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      <Choice label="Paid by" value={method} onChange={setMethod} options={[{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }]} />
      {method !== 'cash' ? (
        <>
          <Input label="Transaction reference (optional)" value={reference} onChangeText={setReference} maxLength={80} />
          <Banner tone="blue">{`This only notes a ${methodName[method]} payment you have already received. The app does not collect money.`}</Banner>
        </>
      ) : null}
    </Dialog>
  );
}

export function InvoiceScreen({ route }: ScreenProps<'Invoice'>) {
  const { id } = route.params;
  const { clinic } = useClinic();
  const { confirm, toast } = useOverlay();
  const owner = useAuth().user!.role === 'owner';
  const nav = useNav();
  const query = useQuery(() => api.invoice(id), [id]);
  const [paying, setPaying] = useState(false);
  const inv = query.data;
  if (!inv) return <Page title="Bill" narrow><Panel flush><Loaded query={query}>{() => null}</Loaded></Panel></Page>;
  const print = async () => { try { await printOrShare(receiptHtml(clinic, inv), inv.number); } catch { toast('The receipt could not be opened for printing.', 'error'); } };
  const voidBill = () => confirm({ title: `Void ${inv.number}?`, message: 'The bill stays on record as void and no longer counts in reports.', confirm: 'Void bill', danger: true, reason: 'Reason', run: async (r) => { query.setData(await api.voidInvoice(id, r)); toast('Bill voided'); } });
  const voidPay = (pid: string, amount: number) => confirm({ title: 'Void this payment?', message: `${formatMoney(amount)} goes back to being due.`, confirm: 'Void payment', danger: true, reason: 'Reason', run: async (r) => { query.setData(await api.voidPayment(id, pid, r)); toast('Payment voided'); } });
  const line = (label: string, value: number, strong?: boolean) => <Row style={{ justifyContent: 'space-between' }}><T v={strong ? 'heading' : 'body'}>{label}</T><T v={strong ? 'heading' : 'body'}>{formatMoney(value)}</T></Row>;
  const paid = inv.payments.some((p) => !p.voided_at);
  return (
    <Page title={inv.number} subtitle={formatDateTime(inv.created_at)} onRefresh={query.reload} refreshing={query.refreshing} actions={
      <>
        {inv.balance > 0 ? <Button icon={Banknote} title="Record payment" onPress={() => setPaying(true)} /> : null}
        <Button tone="secondary" icon={Printer} title={`${Platform.OS === 'web' ? 'Print' : 'Share'} ${paid ? 'receipt' : 'bill'}`} onPress={() => void print()} />
        {owner && inv.status !== 'void' && !inv.paid ? <Button tone="danger" title="Void bill" onPress={voidBill} /> : null}
      </>}>
      {inv.status === 'void' ? <Banner tone="red">{`This bill is void: ${inv.void_reason}`}</Banner> : null}
      <Columns ratio={[1.5, 1]}>
        {[
          <Panel key="a" title="Items" flush action={<InvoicePill status={inv.status} />}>
            {inv.items.map((i, n) => <ListRow key={n}><View style={{ flex: 1 }}><T v="strong">{i.description}</T><T v="small" c={color.inkSoft}>{`${i.quantity} at ${formatMoney(i.unit_price)}`}</T></View><T v="strong">{formatMoney(i.amount)}</T></ListRow>)}
            <View style={{ padding: space.lg, gap: space.sm }}>
              {line('Subtotal', inv.subtotal)}{inv.discount ? line(`Discount (${inv.discount_reason})`, -inv.discount) : null}{line('Total', inv.total, true)}{line('Paid', inv.paid)}{line('Balance due', inv.balance, true)}
            </View>
          </Panel>,
          <React.Fragment key="b">
            <Panel title="Patient" action={<Button small tone="quiet" title="Open record" onPress={() => nav.navigate('Patient', { id: inv.patient.id })} />}>
              <View><T v="strong">{inv.patient.full_name}</T><T v="small" c={color.inkSoft}>{`${inv.patient.code}, ${inv.patient.phone}`}</T>{inv.doctor_name ? <T v="small" c={color.inkSoft}>{`Seen by ${inv.doctor_name}`}</T> : null}</View>
            </Panel>
            <Panel title="Payments" flush>
              {!inv.payments.length ? <Empty title="No payments recorded" /> : inv.payments.map((p, n) => (
                <ListRow key={p.id} last={n === inv.payments.length - 1}>
                  <ReceiptText size={20} color={p.voided_at ? color.inkSoft : color.teal} />
                  <View style={{ flex: 1 }}>
                    <T v="strong" style={p.voided_at ? { textDecorationLine: 'line-through' } : undefined}>{`${formatMoney(p.amount)}, ${methodName[p.method]}`}</T>
                    <T v="small" c={color.inkSoft}>{`${p.receipt_number}, ${formatDateTime(p.created_at)}`}</T>
                    <T v="small" c={color.inkSoft}>{p.voided_at ? `Voided: ${p.void_reason}` : [`Recorded by ${p.recorded_by}`, p.reference && `ref ${p.reference}`].filter(Boolean).join(', ')}</T>
                  </View>
                  {p.voided_at ? <Pill text="Void" tone="red" /> : owner ? <Button small tone="danger" title="Void" onPress={() => voidPay(p.id, p.amount)} /> : null}
                </ListRow>
              ))}
            </Panel>
          </React.Fragment>,
        ]}
      </Columns>
      {paying ? <PayDialog inv={inv} onClose={() => setPaying(false)} onDone={query.setData} /> : null}
    </Page>
  );
}
