/** Dialogs, confirmations and toasts. */
import { Check, X } from '@/components/icons';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { messageOf } from '@/api/client';
import { useSubmit } from '@/hooks/useQuery';
import { color, radius, space } from '@/theme';

import { Banner, Button, IconButton, Input, Row, T, useWide } from './ui';

export function Dialog({ title, onClose, children, footer, width = 520 }: {
  title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; width?: number;
}) {
  const wide = useWide();
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[s.backdrop, { justifyContent: wide ? 'center' : 'flex-end' }]}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={StyleSheet.absoluteFill} tabIndex={-1} />
        <View role="dialog" aria-modal aria-label={title} style={[s.sheet, wide ? { width, borderRadius: radius.sheet } : { width: '100%', paddingBottom: insets.bottom }]}>
          <View style={s.head}><T v="title" style={{ flex: 1 }}>{title}</T><IconButton icon={X} label="Close" onPress={onClose} /></View>
          <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ padding: space.xl, paddingTop: space.sm, gap: space.lg }}>{children}</ScrollView>
          {footer ? <View style={s.foot}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

interface ConfirmOptions {
  title: string; message: string; confirm: string; danger?: boolean; cancel?: string;
  /** Ask for a reason, which is kept in the audit trail. */
  reason?: string;
  run: (reason: string) => Promise<void> | void;
}
interface OverlayApi { toast: (message: string, tone?: 'ok' | 'error') => void; confirm: (o: ConfirmOptions) => void }
const Ctx = createContext<OverlayApi | null>(null);
export const useOverlay = () => useContext(Ctx)!;

export function OverlayProvider({ children }: { children: React.ReactNode }) {
  const [note, setNote] = useState<{ id: number; message: string; tone: 'ok' | 'error' } | null>(null);
  const [asking, setAsking] = useState<ConfirmOptions | null>(null);
  const toast = useCallback((message: string, tone: 'ok' | 'error' = 'ok') => setNote({ id: Date.now(), message, tone }), []);
  const value = useMemo(() => ({ toast, confirm: setAsking }), [toast]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {asking ? <Confirm options={asking} onClose={() => setAsking(null)} /> : null}
      {note ? <Toast key={note.id} {...note} onDone={() => setNote(null)} /> : null}
    </Ctx.Provider>
  );
}

function Confirm({ options: o, onClose }: { options: ConfirmOptions; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const { busy, submit } = useSubmit();
  const go = () => submit(async () => {
    if (o.reason && reason.trim().length < 3) { setError('Give a short reason.'); return; }
    try { await o.run(reason.trim()); onClose(); } catch (e) { setError(messageOf(e)); }
  });
  return (
    <Dialog title={o.title} onClose={onClose} width={460} footer={
      <Row style={{ justifyContent: 'flex-end' }}>
        <Button tone="quiet" title={o.cancel ?? 'Go back'} onPress={onClose} />
        <Button tone={o.danger ? 'danger' : 'primary'} title={o.confirm} busy={busy} onPress={go} />
      </Row>}>
      <T>{o.message}</T>
      {o.reason ? <Input label={o.reason} value={reason} onChangeText={setReason} maxLength={300} autoFocus /> : null}
      {error ? <Banner tone="red">{error}</Banner> : null}
    </Dialog>
  );
}

function Toast({ message, tone, onDone }: { message: string; tone: 'ok' | 'error'; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const y = useRef(new Animated.Value(0)).current;
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility?.(message);
    Animated.spring(y, { toValue: 1, useNativeDriver: Platform.OS !== 'web', speed: 20, bounciness: 4 }).start();
    const t = setTimeout(() => done.current(), tone === 'error' ? 7000 : 3500);
    return () => clearTimeout(t);
  }, [y, message, tone]);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: insets.top + (wide ? 16 : 8), alignItems: 'center', paddingHorizontal: space.lg }}>
      <Animated.View role="status" aria-live="polite" style={[s.toast, { backgroundColor: tone === 'ok' ? color.deep : color.red, opacity: y, transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }] }]}>
        {tone === 'ok' ? <Check size={18} color="#FFFFFF" /> : null}
        <T v="label" c="#FFFFFF" style={{ flexShrink: 1 }}>{message}</T>
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onDone} hitSlop={12}><X size={16} color="#FFFFFF" /></Pressable>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(9, 32, 45, 0.55)', alignItems: 'center' },
  sheet: { backgroundColor: color.surface, maxHeight: '90%', borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.xl, paddingRight: space.md, paddingTop: space.md },
  foot: { borderTopWidth: 1, borderTopColor: color.line, padding: space.lg },
  toast: { flexDirection: 'row', gap: space.md, alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.control, maxWidth: 560 },
});
