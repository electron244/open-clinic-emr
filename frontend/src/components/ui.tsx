/** Shared building blocks. Screens use these instead of styling raw views. */
import type { LucideIcon } from '@/components/icons';
import { AlertTriangle, RefreshCw, Search, X } from '@/components/icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Animated, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text,
  TextInput, View, useWindowDimensions, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';

import { TOUCH, WIDE, color, focusRing, font, radius, space, type } from '@/theme';

export const useWide = () => useWindowDimensions().width >= WIDE;

// ---- text
export function T({ v = 'body', c = color.ink, style, children, ...rest }: {
  v?: keyof typeof type; c?: string; style?: StyleProp<TextStyle>; children?: React.ReactNode; numberOfLines?: number;
  accessibilityRole?: 'header' | 'alert'; selectable?: boolean;
}) {
  const heading = v === 'display' || v === 'title' || v === 'heading';
  return <Text accessibilityRole={heading ? 'header' : undefined} {...(heading && ({ 'aria-level': v === 'display' ? 1 : 2 } as object))} {...rest} style={[type[v], { color: c }, style]}>{children}</Text>;
}

// ---- buttons
type Tone = 'primary' | 'secondary' | 'quiet' | 'danger';
const tones: Record<Tone, { bg: string; hover: string; fg: string; border: string }> = {
  primary: { bg: color.blue, hover: color.bluePressed, fg: '#FFFFFF', border: color.blue },
  secondary: { bg: color.surface, hover: color.blueSoft, fg: color.blue, border: '#A9BFCC' },
  quiet: { bg: 'transparent', hover: color.blueSoft, fg: color.blue, border: 'transparent' },
  danger: { bg: color.surface, hover: color.redSoft, fg: color.red, border: '#DDB0AB' },
};
export function Button({ title, onPress, tone = 'primary', icon: Icon, busy, disabled, grow, small, style }: {
  title: string; onPress: () => void; tone?: Tone; icon?: LucideIcon; busy?: boolean; disabled?: boolean; grow?: boolean;
  small?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const t = tones[tone];
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled: !!off, busy: !!busy }} disabled={off} onPress={onPress}
      style={({ pressed, hovered }: any) => [
        s.button, focusRing, { backgroundColor: pressed || hovered ? t.hover : t.bg, borderColor: t.border, opacity: off ? 0.55 : 1 },
        small && { minHeight: 40, paddingHorizontal: 12 }, grow && { flex: 1 }, style,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={t.fg} /> : Icon ? <Icon size={18} color={t.fg} /> : null}
      <Text style={[type.strong, { color: t.fg, textAlign: 'center' }, small && { fontSize: 14, lineHeight: 20 }]}>{title}</Text>
    </Pressable>
  );
}
export function IconButton({ icon: Icon, label, onPress, c = color.inkSoft }: { icon: LucideIcon; label: string; onPress: () => void; c?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ hovered, pressed }: any) => [s.iconButton, focusRing, (hovered || pressed) && { backgroundColor: color.sunken }]}>
      <Icon size={20} color={c} />
    </Pressable>
  );
}

// ---- layout
export function Panel({ title, action, children, style, flush }: {
  title?: string; action?: React.ReactNode; children?: React.ReactNode; style?: StyleProp<ViewStyle>; flush?: boolean;
}) {
  return (
    <View style={[s.panel, style]}>
      {(title || action) && (
        <View style={s.panelHead}>
          <T v="heading" style={{ flexShrink: 1 }}>{title}</T>
          {action}
        </View>
      )}
      <View style={flush ? undefined : { padding: space.lg, gap: space.lg }}>{children}</View>
    </View>
  );
}
export function Row({ children, gap = space.sm, wrap = true, style }: { children: React.ReactNode; gap?: number; wrap?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap, flexWrap: wrap ? 'wrap' : 'nowrap', maxWidth: '100%' }, wrap && { flexShrink: 1 }, style]}>{children}</View>;
}
/** Side by side on wide screens, stacked on phones. */
export function Columns({ children, ratio }: { children: React.ReactNode; ratio?: number[] }) {
  const wide = useWide();
  return (
    <View style={{ flexDirection: wide ? 'row' : 'column', gap: space.lg, alignItems: wide ? 'flex-start' : 'stretch' }}>
      {React.Children.toArray(children).map((c, i) => <View key={i} style={wide ? { flex: ratio?.[i] ?? 1, minWidth: 0, gap: space.lg } : { gap: space.lg }}>{c}</View>)}
    </View>
  );
}
export function ListRow({ children, onPress, label, last }: { children: React.ReactNode; onPress?: () => void; label?: string; last?: boolean }) {
  const base = [s.row, last && { borderBottomWidth: 0 }];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ hovered, pressed }: any) => [...base, focusRing, (hovered || pressed) && { backgroundColor: color.blueSoft }]}>
      {children}
    </Pressable>
  );
}
/** A label with its value. `cell` lets several share a row. */
export function Fact({ label, value, strong, cell }: { label: string; value?: string | null; strong?: boolean; cell?: boolean }) {
  return (
    <View style={cell ? { minWidth: 130, flexGrow: 1, flexBasis: 130 } : undefined}>
      <T v="small" c={color.inkSoft}>{label}</T>
      <T v={strong ? 'strong' : 'body'} selectable>{value || 'Not recorded'}</T>
    </View>
  );
}

/** Page frame: title, actions, pull to refresh, keyboard handling and a readable maximum width. */
export function Page({ title, subtitle, actions, children, onRefresh, refreshing, narrow, footer }: {
  title: string; subtitle?: string; actions?: React.ReactNode; children: React.ReactNode; onRefresh?: () => void; refreshing?: boolean;
  narrow?: boolean; footer?: React.ReactNode;
}) {
  const wide = useWide();
  const frame = { width: '100%' as const, maxWidth: narrow ? 760 : 1240, alignSelf: 'center' as const, paddingHorizontal: wide ? space.xxl : space.lg };
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingVertical: wide ? space.xl : space.lg }}
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={color.blue} /> : undefined}>
        <View style={[frame, { gap: space.lg }]}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <View style={{ flexShrink: 1 }}>
              <T v="display">{title}</T>
              {subtitle ? <T c={color.inkSoft}>{subtitle}</T> : null}
            </View>
            {actions ? <Row>{actions}</Row> : null}
          </View>
          {children}
        </View>
      </ScrollView>
      {footer ? <View style={s.footer}><View style={frame}>{footer}</View></View> : null}
    </KeyboardAvoidingView>
  );
}

// ---- status
export type PillTone = 'blue' | 'teal' | 'amber' | 'red' | 'grey';
const pills: Record<PillTone, [string, string]> = {
  blue: [color.blueSoft, color.blue], teal: [color.tealSoft, color.teal], amber: [color.amberSoft, color.amber],
  red: [color.redSoft, color.red], grey: [color.sunken, color.inkSoft],
};
export function Pill({ text, tone = 'grey' }: { text: string; tone?: PillTone }) {
  return <View style={[s.pill, { backgroundColor: pills[tone][0] }]}><Text style={[type.label, { color: pills[tone][1] }]}>{text}</Text></View>;
}
export function Banner({ tone = 'amber', children, action }: { tone?: PillTone; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <View accessibilityRole="alert" style={[s.banner, { backgroundColor: pills[tone][0] }]}>
      <AlertTriangle size={18} color={pills[tone][1]} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 2 }}>{typeof children === 'string' ? <T c={pills[tone][1]}>{children}</T> : children}</View>
      {action}
    </View>
  );
}
export function Empty({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <View style={{ padding: space.xl, alignItems: 'flex-start', gap: space.sm }}>
      <T v="strong">{title}</T>
      {hint ? <T c={color.inkSoft} style={{ maxWidth: 520 }}>{hint}</T> : null}
      {action ? <View style={{ marginTop: space.sm }}>{action}</View> : null}
    </View>
  );
}
export function Skeleton({ rows = 4 }: { rows?: number }) {
  const pulse = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    let loop: Animated.CompositeAnimation | undefined;
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce || !live) return;
      const step = (toValue: number) => Animated.timing(pulse, { toValue, duration: 700, useNativeDriver: Platform.OS !== 'web' });
      loop = Animated.loop(Animated.sequence([step(1), step(0.5)]));
      loop.start();
    });
    return () => { live = false; loop?.stop(); };
  }, [pulse]);
  return (
    <View accessibilityLabel="Loading" style={{ padding: space.lg, gap: space.lg }}>
      {Array.from({ length: rows }, (_, i) => (
        <Animated.View key={i} style={{ opacity: pulse, gap: space.sm }}>
          <View style={{ height: 16, width: `${62 - (i % 3) * 12}%`, borderRadius: 4, backgroundColor: color.sunken }} />
          <View style={{ height: 12, width: `${38 + (i % 2) * 14}%`, borderRadius: 4, backgroundColor: color.sunken }} />
        </Animated.View>
      ))}
    </View>
  );
}
/** Loading, failed, empty or ready: every list and record goes through this. */
export function Loaded<D>({ query, rows, empty, children }: {
  query: { data?: D; error?: string; loading: boolean; reload: () => void }; rows?: number; empty?: React.ReactNode; children: (data: D) => React.ReactNode;
}) {
  const retry = <Button small tone="secondary" icon={RefreshCw} title="Try again" onPress={query.reload} />;
  if (query.data === undefined) {
    if (query.loading || !query.error) return <Skeleton rows={rows} />;
    return <Empty title="This could not be loaded" hint={query.error} action={retry} />;
  }
  const isEmpty = empty !== undefined && (Array.isArray(query.data) ? !query.data.length : (query.data as any)?.items?.length === 0);
  return (
    <>
      {query.error ? <View style={{ padding: space.md }}><Banner action={retry}>{`Showing earlier information. ${query.error}`}</Banner></View> : null}
      {isEmpty ? empty : children(query.data)}
    </>
  );
}

// ---- inputs
export function Field({ label, error, hint, children, style }: { label: string; error?: string; hint?: string; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ gap: space.xs, flexGrow: 1 }, style]}>
      <T v="label">{label}</T>
      {children}
      {error ? <T v="small" c={color.red} accessibilityRole="alert">{error}</T> : hint ? <T v="small" c={color.inkSoft}>{hint}</T> : null}
    </View>
  );
}
export interface InputProps extends TextInputProps { label: string; error?: string; hint?: string; suffix?: string; boxStyle?: StyleProp<ViewStyle> }
export function Input({ label, error, hint, suffix, boxStyle, multiline, style, ...rest }: InputProps) {
  const [focus, setFocus] = useState(false);
  return (
    <Field label={label} error={error} hint={hint} style={boxStyle}>
      <View style={[s.inputBox, { borderColor: error ? color.red : focus ? color.blue : '#A9BFCC' }, focus && { boxShadow: `0 0 0 2px ${color.blueSoft}` } as any]}>
        <TextInput accessibilityLabel={label} placeholderTextColor="#6B8290" multiline={multiline} {...rest}
          onFocus={(e) => { setFocus(true); rest.onFocus?.(e); }} onBlur={(e) => { setFocus(false); rest.onBlur?.(e); }}
          style={[s.input, multiline && { minHeight: 88, textAlignVertical: 'top', paddingTop: 10 }, style]} />
        {suffix ? <T v="small" c={color.inkSoft} style={{ paddingRight: space.md }}>{suffix}</T> : null}
      </View>
    </Field>
  );
}
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <View style={[s.inputBox, { borderColor: '#A9BFCC', flexGrow: 1, flexBasis: 240 }]}>
      <Search size={18} color={color.inkSoft} style={{ marginLeft: space.md }} />
      <TextInput accessibilityLabel={placeholder} placeholder={placeholder} placeholderTextColor="#6B8290" value={value} onChangeText={onChange}
        autoCorrect={false} autoCapitalize="none" returnKeyType="search" style={[s.input, { paddingLeft: space.sm }]} />
      {value ? <IconButton icon={X} label="Clear search" onPress={() => onChange('')} /> : null}
    </View>
  );
}
/** One choice from a few, all visible at once. */
export function Choice<V extends string>({ label, value, options, onChange, error }: {
  label?: string; value: V | null; options: { value: V; label: string }[]; onChange: (v: V) => void; error?: string;
}) {
  const body = (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, flexShrink: 1, maxWidth: '100%' }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} onPress={() => onChange(o.value)}
            style={({ hovered }: any) => [s.choice, focusRing, on ? { backgroundColor: color.blue, borderColor: color.blue } : hovered && { backgroundColor: color.blueSoft }]}>
            <Text style={[type.label, { color: on ? '#FFFFFF' : color.ink }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
  return label ? <Field label={label} error={error}>{body}</Field> : body;
}
export function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value }} aria-checked={value} onPress={() => onChange(!value)}
      style={[focusRing, { flexDirection: 'row', gap: space.md, alignItems: 'center', minHeight: TOUCH }]}>
      <View style={{ width: 44, height: 26, borderRadius: 13, padding: 3, backgroundColor: value ? color.teal : '#8FA5B1', alignItems: value ? 'flex-end' : 'flex-start' }}>
        <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF' }} />
      </View>
      <View style={{ flex: 1 }}><T v="label">{label}</T>{hint ? <T v="small" c={color.inkSoft}>{hint}</T> : null}</View>
    </Pressable>
  );
}
export function Pager({ page, pageSize, total, onChange }: { page: number; pageSize: number; total: number; onChange: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages < 2) return null;
  return (
    <Row style={{ padding: space.md, justifyContent: 'space-between' }}>
      <Button small tone="secondary" title="Previous" disabled={page <= 1} onPress={() => onChange(page - 1)} />
      <T v="small" c={color.inkSoft}>{`Page ${page} of ${pages}`}</T>
      <Button small tone="secondary" title="Next" disabled={page >= pages} onPress={() => onChange(page + 1)} />
    </Row>
  );
}

const s = StyleSheet.create({
  button: { minHeight: TOUCH, paddingHorizontal: 16, paddingVertical: 6, borderRadius: radius.control, borderWidth: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  iconButton: { width: TOUCH, height: TOUCH, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  panel: { backgroundColor: color.surface, borderRadius: radius.panel, borderWidth: 1, borderColor: color.line, overflow: 'hidden' },
  panelHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', alignContent: 'center', gap: space.md, flexWrap: 'wrap', paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: color.line, minHeight: 56 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: color.line, minHeight: 60 },
  pill: { paddingHorizontal: 10, paddingVertical: 2, borderRadius: 4, alignSelf: 'center' },
  banner: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.control, alignItems: 'flex-start' },
  inputBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: color.surface, borderWidth: 1, borderRadius: radius.control, minHeight: TOUCH },
  input: { flex: 1, minWidth: 0, minHeight: TOUCH - 2, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 16, color: color.ink, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null) },
  choice: { minHeight: TOUCH, paddingHorizontal: 14, justifyContent: 'center', borderRadius: radius.control, borderWidth: 1, borderColor: '#A9BFCC', backgroundColor: color.surface },
  footer: { borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.surface, paddingVertical: space.md },
});
