/** Navigation frame: a side rail on wide screens, a bottom bar on phones. */
import { CalendarDays, ChartColumn, House, ListOrdered, Lock, LogOut, Menu, ReceiptText, Settings, Users, type LucideIcon } from '@/components/icons';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Dialog, useOverlay } from '@/components/Overlay';
import { ListRow, T, useWide } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useClinic } from '@/context/ClinicContext';
import { color, radius, space } from '@/theme';
import type { Role } from '@/types';
import { roleName } from '@/utils/labels';

import { RoleSwitcherBanner } from './RoleSwitcherBanner';
import type { Section } from './types';

const all: { key: Section; label: string; icon: LucideIcon; roles?: Role[] }[] = [
  { key: 'Home', label: 'Today', icon: House },
  { key: 'Queue', label: 'Queue', icon: ListOrdered },
  { key: 'Appointments', label: 'Appointments', icon: CalendarDays },
  { key: 'Patients', label: 'Patients', icon: Users },
  { key: 'Billing', label: 'Billing', icon: ReceiptText },
  { key: 'Finance', label: 'Finance', icon: ChartColumn, roles: ['owner', 'doctor'] },
  { key: 'Settings', label: 'Settings', icon: Settings },
];

export function Shell({ current, onSelect, children }: { current?: Section; onSelect: (s: Section) => void; children: React.ReactNode }) {
  const { session, signOut, lock } = useAuth();
  const { clinic } = useClinic();
  const { confirm } = useOverlay();
  const wide = useWide();
  const insets = useSafeAreaInsets();
  const [more, setMore] = useState(false);
  const user = session!.user;
  const items = all.filter((i) => !i.roles || i.roles.includes(user.role));
  const leave = () => confirm({ title: 'Sign out?', message: 'Anything you have not saved on this screen will be lost.', confirm: 'Sign out', run: signOut });

  if (wide) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: color.bg }}>
        <View role="navigation" style={[s.rail, { paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.md }]}>
          <View style={{ paddingHorizontal: space.md, paddingBottom: space.xl }}><T v="heading" c={color.onDeep}>{clinic.name}</T></View>
          <ScrollView contentContainerStyle={{ gap: 2 }}>
            {items.map((i) => <RailItem key={i.key} icon={i.icon} label={i.label} on={current === i.key} onPress={() => onSelect(i.key)} />)}
          </ScrollView>
          <View style={{ borderTopWidth: 1, borderTopColor: color.deepLine, paddingTop: space.md, gap: 2 }}>
            <View style={{ paddingHorizontal: space.md, paddingBottom: space.sm }}>
              <T v="strong" c={color.onDeep}>{user.full_name}</T><T v="small" c={color.onDeepSoft}>{roleName[user.role]}</T>
            </View>
            {session!.has_pin ? <RailItem icon={Lock} label="Lock screen" onPress={lock} /> : null}
            <RailItem icon={LogOut} label="Sign out" onPress={leave} />
          </View>
        </View>
        <View role="main" style={{ flex: 1, minWidth: 0, paddingTop: insets.top }}><RoleSwitcherBanner />{children}</View>
      </View>
    );
  }

  const primary = items.slice(0, 1).concat(items.filter((i) => ['Queue', 'Patients', 'Billing'].includes(i.key)));
  const rest = items.filter((i) => !primary.includes(i));
  const pick = (k: Section) => { setMore(false); onSelect(k); };
  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <View style={{ height: insets.top, backgroundColor: color.deep }} />
      <RoleSwitcherBanner />
      <View role="main" style={{ flex: 1 }}>{children}</View>
      <View role="navigation" style={[s.bar, { paddingBottom: insets.bottom }]}>
        {primary.map((i) => <BarItem key={i.key} icon={i.icon} label={i.label} on={current === i.key} onPress={() => pick(i.key)} />)}
        <BarItem icon={Menu} label="More" on={rest.some((i) => i.key === current)} onPress={() => setMore(true)} />
      </View>
      {more ? (
        <Dialog title={clinic.name} onClose={() => setMore(false)}>
          <T c={color.inkSoft}>{`${user.full_name}, ${roleName[user.role]}`}</T>
          <View style={{ marginHorizontal: -space.xl }}>
            {rest.map((i) => <ListRow key={i.key} onPress={() => pick(i.key)}><i.icon size={20} color={color.blue} /><T v="strong">{i.label}</T></ListRow>)}
            {session!.has_pin ? <ListRow onPress={() => { setMore(false); lock(); }}><Lock size={20} color={color.blue} /><T v="strong">Lock screen</T></ListRow> : null}
            <ListRow last onPress={() => { setMore(false); leave(); }}><LogOut size={20} color={color.red} /><T v="strong" c={color.red}>Sign out</T></ListRow>
          </View>
        </Dialog>
      ) : null}
    </View>
  );
}

function RailItem({ icon: Icon, label, on, onPress }: { icon: LucideIcon; label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" aria-current={on ? 'page' : undefined} onPress={onPress}
      style={({ hovered }: any) => [s.railItem, on ? { backgroundColor: color.onDeep } : hovered && { backgroundColor: color.deepLine }, { outlineColor: '#FFFFFF', outlineOffset: 2 } as any]}>
      <Icon size={20} color={on ? color.blue : color.onDeepSoft} />
      <T v="strong" c={on ? color.deep : color.onDeep}>{label}</T>
    </Pressable>
  );
}
function BarItem({ icon: Icon, label, on, onPress }: { icon: LucideIcon; label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" aria-current={on ? 'page' : undefined} onPress={onPress} style={{ flex: 1, minHeight: 58, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
      <Icon size={22} color={on ? color.blue : color.inkSoft} />
      <T v="label" c={on ? color.blue : color.inkSoft} style={{ fontSize: 13 }}>{label}</T>
    </Pressable>
  );
}
const s = StyleSheet.create({
  rail: { width: 232, backgroundColor: color.deep, paddingHorizontal: space.md },
  railItem: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingHorizontal: space.md, borderRadius: radius.control },
  bar: { flexDirection: 'row', backgroundColor: color.surface, borderTopWidth: 1, borderTopColor: color.line },
});
