import { Plus } from '@/components/icons';
import React, { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';

import { api } from '@/api';
import { messageOf } from '@/api/client';
import { DateField } from '@/components/DateField';
import { Dialog, useOverlay } from '@/components/Overlay';
import { Banner, Button, Choice, Columns, Empty, Input, ListRow, Loaded, Page, Pager, Panel, Pill, Row, T, useWide } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useQuery, useSubmit } from '@/hooks/useQuery';
import { color, font, space } from '@/theme';
import type { Asset, Summary } from '@/types';
import { addDays, formatDay, today } from '@/utils/dates';
import { capital, expenseCategories, methodName, newKey } from '@/utils/labels';
import { formatMoney, moneyInput, parseMoney } from '@/utils/money';

type Tab = 'summary' | 'expenses' | 'equipment';

export function FinanceScreen() {
  const owner = useAuth().user!.role === 'owner';
  const [tab, setTab] = useState<Tab>('summary');
  const [start, setStart] = useState(addDays(today(), -29));
  const [end, setEnd] = useState(today());
  const presets: [string, string][] = [['Today', today()], ['7 days', addDays(today(), -6)], ['30 days', addDays(today(), -29)], ['This month', `${today().slice(0, 8)}01`]];
  return (
    <Page title="Finance" subtitle={owner ? 'Whole clinic' : 'Bills from your own visits'}>
      {owner ? <Choice value={tab} onChange={setTab} options={[{ value: 'summary', label: 'Income and expenses' }, { value: 'expenses', label: 'Expense ledger' }, { value: 'equipment', label: 'Equipment' }]} /> : null}
      {tab !== 'equipment' ? (
        <Row gap={space.md} style={{ alignItems: 'flex-end' }}>
          <View style={{ width: 170 }}><DateField label="From" value={start} max={end} onChange={(v) => v && setStart(v)} /></View>
          <View style={{ width: 170 }}><DateField label="To" value={end} min={start} max={today()} onChange={(v) => v && setEnd(v)} /></View>
          <Row>{presets.map(([label, from]) => <Button key={label} small tone={start === from && end === today() ? 'primary' : 'secondary'} title={label} onPress={() => { setStart(from); setEnd(today()); }} />)}</Row>
        </Row>
      ) : null}
      {tab === 'summary' ? <SummaryTab start={start} end={end} /> : tab === 'expenses' ? <ExpensesTab key={`${start}${end}`} start={start} end={end} /> : <EquipmentTab />}
    </Page>
  );
}

function SummaryTab({ start, end }: { start: string; end: string }) {
  const query = useQuery(() => api.summary(start, end), [start, end]);
  const row = (label: string, value: number, opts: { hint?: string; strong?: boolean; last?: boolean } = {}) => (
    <ListRow last={opts.last}><View style={{ flex: 1 }}><T v={opts.strong ? 'strong' : 'body'}>{label}</T>{opts.hint ? <T v="small" c={color.inkSoft}>{opts.hint}</T> : null}</View><T v={opts.strong ? 'heading' : 'body'}>{formatMoney(value)}</T></ListRow>
  );
  if (!query.data) return <Panel flush><Loaded query={query}>{() => null}</Loaded></Panel>;
  const s: Summary = query.data;
  const methods = Object.entries(s.collected_by_method);
  const cats = Object.entries(s.expenses_by_category ?? {}).sort((a, b) => b[1] - a[1]);
  return (
    <>
      {query.error ? <Banner tone="red">{query.error}</Banner> : null}
      <DailyChart s={s} />
      <Columns>
        <Panel title="Billed" flush>
          {row('Charges before discount', s.gross, { hint: `${s.invoice_count} ${s.invoice_count === 1 ? 'bill' : 'bills'}` })}
          {row('Discounts', -s.discounts)}
          {row('Revenue billed', s.billed, { strong: true })}
          {row('Still due on these bills', s.outstanding_in_period)}
          {row('Due on all bills, any date', s.outstanding_total, { last: true })}
        </Panel>
        <Panel title="Collected" flush>
          {methods.length ? methods.map(([m, v]) => <React.Fragment key={m}>{row(methodName[m], v!)}</React.Fragment>) : <Empty title="No payments in these dates" />}
          {row('Payments collected', s.collected, { strong: true, last: true, hint: 'Counted on the day received' })}
        </Panel>
        {s.expenses !== undefined ? (
          <Panel title="Spent and left" flush>
            {cats.map(([k, v]) => <React.Fragment key={k}>{row(capital(k), v)}</React.Fragment>)}
            {row('Expenses', s.expenses, { strong: true })}
            {row('Profit', s.profit!, { strong: true, hint: 'Revenue billed minus expenses' })}
            {row('Net cash', s.net_cash!, { strong: true, last: true, hint: 'Payments collected minus expenses' })}
          </Panel>
        ) : null}
      </Columns>
    </>
  );
}

function DailyChart({ s }: { s: Summary }) {
  const wide = useWide();
  const [width, setWidth] = useState(0);
  const max = Math.max(...s.days.flatMap((d) => [d.billed, d.collected]), 1);
  if (max === 1) return <Panel title="Day by day"><T c={color.inkSoft}>No bills or payments in these dates.</T></Panel>;
  const step = [1, 2, 5, 10].map((m) => m * 10 ** Math.floor(Math.log10(max / 3))).find((x) => max / x <= 4) ?? max;
  const top = Math.ceil(max / step) * step;
  const h = wide ? 220 : 180, left = 64, bottom = 26;
  const w = Math.max(width, left + s.days.length * 16);
  const slot = (w - left) / s.days.length;
  const y = (v: number) => 8 + (h - bottom - 8) * (1 - v / top);
  const bar = Math.min(14, Math.max(3, slot * 0.36));
  const every = Math.ceil(56 / slot);
  return (
    <Panel title="Day by day" action={<Row gap={space.lg}>{([['Billed', color.blue], ['Collected', '#2FA39B']] as const).map(([n, c]) => <Row key={n}><View style={{ width: 12, height: 12, borderRadius: 2, backgroundColor: c }} /><T v="small">{n}</T></Row>)}</Row>}>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityLabel={`Bar chart. ${formatMoney(s.billed)} billed and ${formatMoney(s.collected)} collected in total.`}>
        <ScrollView horizontal>
          {width ? (
            <Svg width={w} height={h}>
              {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((v) => (
                <React.Fragment key={v}><Line x1={left} x2={w} y1={y(v)} y2={y(v)} stroke={color.line} strokeWidth={1} /><SvgText x={left - 8} y={y(v) + 4} fontSize={12} fontFamily={font.regular} fill={color.inkSoft} textAnchor="end">{formatMoney(v)}</SvgText></React.Fragment>
              ))}
              {s.days.map((d, i) => {
                const cx = left + slot * (i + 0.5);
                return (
                  <React.Fragment key={d.date}>
                    <Rect x={cx - bar - 1} y={y(d.billed)} width={bar} height={y(0) - y(d.billed)} fill={color.blue} rx={1.5} />
                    <Rect x={cx + 1} y={y(d.collected)} width={bar} height={y(0) - y(d.collected)} fill="#2FA39B" rx={1.5} />
                    {i % every === 0 ? <SvgText x={cx} y={h - 6} fontSize={12} fontFamily={font.regular} fill={color.inkSoft} textAnchor="middle">{formatDay(d.date).slice(0, -5)}</SvgText> : null}
                  </React.Fragment>
                );
              })}
            </Svg>
          ) : null}
        </ScrollView>
      </View>
    </Panel>
  );
}

function ExpensesTab({ start, end }: { start: string; end: string }) {
  const { confirm, toast } = useOverlay();
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const query = useQuery(() => api.expenses({ start, end, category, page }), [category, page]);
  const add = <Button small icon={Plus} title="Add expense" onPress={() => setAdding(true)} />;
  return (
    <>
      <Choice value={category} onChange={(v) => { setCategory(v); setPage(1); }} options={[{ value: '', label: 'All' }, ...expenseCategories.map((c) => ({ value: c as string, label: capital(c) }))]} />
      <Panel title="Expenses" flush action={add}>
        <Loaded query={query} empty={<Empty title="No expenses in these dates" />}>
          {(d) => (
            <>
              {d.items.map((e, i) => (
                <ListRow key={e.id} last={i === d.items.length - 1}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <T v="strong" style={e.voided_at ? { textDecorationLine: 'line-through' } : undefined}>{e.description}</T>
                    <T v="small" c={color.inkSoft}>{[formatDay(e.spent_on), capital(e.category), e.vendor, methodName[e.method], e.voided_at && `voided: ${e.void_reason}`].filter(Boolean).join(', ')}</T>
                  </View>
                  <T v="strong">{formatMoney(e.amount)}</T>
                  {e.voided_at ? <Pill text="Void" tone="red" /> : <Button small tone="danger" title="Void" onPress={() => confirm({ title: 'Void this expense?', message: `${e.description}, ${formatMoney(e.amount)}. It stays in the ledger but stops counting.`, confirm: 'Void expense', danger: true, reason: 'Reason', run: async (r) => { await api.voidExpense(e.id, r); toast('Expense voided'); void query.reload(); } })} />}
                </ListRow>
              ))}
              <Pager page={d.page} pageSize={d.page_size} total={d.total} onChange={setPage} />
            </>
          )}
        </Loaded>
      </Panel>
      {adding ? <ExpenseDialog onClose={() => setAdding(false)} onDone={() => void query.reload()} /> : null}
    </>
  );
}

function ExpenseDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { toast } = useOverlay();
  const [f, setF] = useState({ category: 'supplies', description: '', vendor: '', amount: '', method: 'cash', spent_on: today() });
  const [error, setError] = useState('');
  const key = useRef(newKey());
  const { busy, submit } = useSubmit();
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const go = () => submit(async () => {
    const amount = parseMoney(f.amount);
    if (!amount) return setError('Enter an amount in rupees.');
    try { await api.addExpense({ ...f, amount, idempotency_key: key.current }); toast('Expense added'); onDone(); onClose(); } catch (e) { setError(messageOf(e)); }
  });
  return (
    <Dialog title="Add an expense" onClose={onClose} footer={<Button title="Add expense" busy={busy} onPress={go} />}>
      {error ? <Banner tone="red">{error}</Banner> : null}
      <Input label="What was it for?" value={f.description} onChangeText={set('description')} />
      <Choice label="Category" value={f.category} onChange={set('category')} options={expenseCategories.map((c) => ({ value: c as string, label: capital(c) }))} />
      <Row gap={space.md} style={{ alignItems: 'flex-start' }}><Input label="Amount (₹)" value={f.amount} onChangeText={set('amount')} keyboardType="decimal-pad" boxStyle={{ flexBasis: 140 }} /><DateField label="Date" value={f.spent_on} max={today()} onChange={set('spent_on')} /></Row>
      <Choice label="Paid by" value={f.method} onChange={set('method')} options={['cash', 'upi', 'card', 'bank'].map((m) => ({ value: m, label: methodName[m] }))} />
      <Input label="Vendor (optional)" value={f.vendor} onChangeText={set('vendor')} />
    </Dialog>
  );
}

function EquipmentTab() {
  const query = useQuery(() => api.assets(), []);
  const [edit, setEdit] = useState<{ asset?: Asset } | null>(null);
  const live = (query.data ?? []).filter((a) => !a.disposed_on);
  return (
    <>
      <Panel title="Medical equipment" flush action={<Button small icon={Plus} title="Add equipment" onPress={() => setEdit({})} />}>
        <Loaded query={query} empty={<Empty title="No equipment recorded" hint="Add items to track what they cost and what they are worth now." />}>
          {(list) => (
            <>
              {list.map((a) => (
                <ListRow key={a.id} label={`Edit ${a.name}`} onPress={() => setEdit({ asset: a })}>
                  <View style={{ flex: 1, minWidth: 0 }}><T v="strong">{a.name}</T><T v="small" c={color.inkSoft}>{[a.category, `bought ${formatDay(a.purchased_on)} for ${formatMoney(a.cost)}`, a.disposed_on && `disposed of ${formatDay(a.disposed_on)}`].filter(Boolean).join(', ')}</T></View>
                  <View style={{ alignItems: 'flex-end' }}><T v="strong">{formatMoney(a.book_value)}</T><T v="small" c={color.inkSoft}>value now</T></View>
                </ListRow>
              ))}
              <Row style={{ justifyContent: 'space-between', padding: space.lg }}><T v="heading">Total value now</T><T v="heading">{formatMoney(live.reduce((n, a) => n + a.book_value, 0))}</T></Row>
            </>
          )}
        </Loaded>
      </Panel>
      <T v="small" c={color.inkSoft}>Values fall evenly from the purchase cost to the final value over the item's useful life. This is an estimate, not a market valuation.</T>
      {edit ? <AssetDialog asset={edit.asset} onClose={() => setEdit(null)} onDone={() => void query.reload()} /> : null}
    </>
  );
}

function AssetDialog({ asset, onClose, onDone }: { asset?: Asset; onClose: () => void; onDone: () => void }) {
  const { toast } = useOverlay();
  const [f, setF] = useState({
    name: asset?.name ?? '', category: asset?.category ?? '', serial_no: asset?.serial_no ?? '', purchased_on: asset?.purchased_on ?? '', cost: asset ? moneyInput(asset.cost) : '',
    salvage: asset ? moneyInput(asset.salvage_value) : '0', life: String(asset?.useful_life_years ?? 5), disposed_on: asset?.disposed_on ?? '',
  });
  const [error, setError] = useState('');
  const { busy, submit } = useSubmit();
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const go = () => submit(async () => {
    const cost = parseMoney(f.cost), salvage_value = parseMoney(f.salvage || '0');
    if (!cost || salvage_value === null || !f.purchased_on || !/^\d{1,2}$/.test(f.life)) return setError('Enter the purchase date, cost, final value and useful life.');
    try {
      await api.saveAsset({ name: f.name, category: f.category, serial_no: f.serial_no, purchased_on: f.purchased_on, cost, salvage_value, useful_life_years: Number(f.life), disposed_on: f.disposed_on || null }, asset?.id);
      toast('Equipment saved'); onDone(); onClose();
    } catch (e) { setError(messageOf(e)); }
  });
  return (
    <Dialog title={asset ? 'Edit equipment' : 'Add equipment'} onClose={onClose} footer={<Button title="Save equipment" busy={busy} onPress={go} />}>
      {error ? <Banner tone="red">{error}</Banner> : null}
      <Input label="Name" value={f.name} onChangeText={set('name')} />
      <Row gap={space.md}><Input label="Category (optional)" value={f.category} onChangeText={set('category')} boxStyle={{ flexBasis: 160 }} /><Input label="Serial number (optional)" value={f.serial_no} onChangeText={set('serial_no')} boxStyle={{ flexBasis: 160 }} /></Row>
      <Row gap={space.md}><DateField label="Bought on" value={f.purchased_on} max={today()} onChange={set('purchased_on')} /><Input label="Cost (₹)" value={f.cost} onChangeText={set('cost')} keyboardType="decimal-pad" boxStyle={{ flexBasis: 160 }} /></Row>
      <Row gap={space.md} style={{ alignItems: 'flex-start' }}><Input label="Useful life (years)" value={f.life} onChangeText={set('life')} keyboardType="number-pad" boxStyle={{ flexBasis: 160 }} /><Input label="Final value (₹)" value={f.salvage} onChangeText={set('salvage')} keyboardType="decimal-pad" hint="Worth at the end of its life." boxStyle={{ flexBasis: 160 }} /></Row>
      {asset ? <DateField label="Disposed of on (optional)" value={f.disposed_on} min={f.purchased_on} max={today()} onChange={set('disposed_on')} /> : null}
    </Dialog>
  );
}
