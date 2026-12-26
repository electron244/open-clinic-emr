import { RefreshCw } from '@/components/icons';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/api';
import { API_URL, ApiError, messageOf } from '@/api/client';
import { Token } from '@/components/Token';
import { Banner, Button, Input, Row, T, Toggle, useWide } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useSubmit } from '@/hooks/useQuery';
import { color, radius, space } from '@/theme';
import type { Role } from '@/types';
import { roleName } from '@/utils/labels';

function Frame({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  const wide = useWide();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: color.deep }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: space.lg, paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xl }}>
        <View style={{ flexDirection: wide ? 'row' : 'column', width: '100%', maxWidth: wide ? 940 : 460, gap: wide ? 72 : space.xl, alignItems: wide ? 'center' : 'stretch' }}>
          <View style={{ flex: wide ? 1 : undefined, gap: space.lg, alignItems: 'flex-start' }}>
            <Token value="24" size={wide ? 'xl' : 'md'} active behind={color.deep} />
            <T v="display" c={color.onDeep}>Open Clinic EMR</T>
            {wide ? <T c={color.onDeepSoft} style={{ maxWidth: 340 }}>Queue, consultations, prescriptions and billing for a small clinic, kept on your own server.</T> : null}
          </View>
          <View role="main" style={{ flex: wide ? 1.1 : undefined, backgroundColor: color.surface, borderRadius: radius.sheet, padding: space.xl, gap: space.lg }}>
            <View style={{ gap: space.xs }}><T v="title">{title}</T>{intro ? <T c={color.inkSoft}>{intro}</T> : null}</View>
            {children}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function LoginScreen() {
  const { signIn, demoSignIn, notice, demoAvailable } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const { busy, submit } = useSubmit();
  const attempt = (work: () => Promise<void>) => submit(async () => {
    setError('');
    try { await work(); } catch (e) { setError(messageOf(e)); }
  });
  const go = () => attempt(async () => {
    if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
    await signIn(email, password);
  });
  return (
    <Frame title="Sign in">
      {error || notice ? <Banner tone={error ? 'red' : 'amber'}>{error || notice}</Banner> : null}
      <Input label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} autoComplete="email" keyboardType="email-address" returnKeyType="next" />
      <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" returnKeyType="go" onSubmitEditing={go} />
      <Button title="Sign in" onPress={go} busy={busy} />
      <T v="small" c={color.inkSoft}>Forgotten your password? The clinic owner can give you a temporary one.</T>
      {demoAvailable ? (
        <View style={{ gap: space.sm, borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.lg }}>
          <T v="label">Demo: open as</T>
          <Row>{(['owner', 'doctor', 'receptionist'] as Role[]).map((r) => <Button key={r} small tone="secondary" title={roleName[r]} onPress={() => attempt(() => demoSignIn(r))} />)}</Row>
        </View>
      ) : null}
    </Frame>
  );
}

export function SetupScreen() {
  const { setup, start } = useAuth();
  const [f, setF] = useState({ setup_code: '', clinic_name: '', clinic_phone: '', clinic_address: '', full_name: '', email: '', password: '', practices: true });
  const [again, setAgain] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const { busy, submit } = useSubmit();
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const go = () => submit(async () => {
    setErrors({}); setError('');
    if (f.password !== again) { setErrors({ again: 'The two passwords do not match.' }); return; }
    try { await setup({ ...f, email: f.email.trim() }); } catch (e) {
      if (e instanceof ApiError && e.code === 'already_set_up') { await start(); return; }
      if (e instanceof ApiError) setErrors(e.fields);
      setError(messageOf(e));
    }
  });
  return (
    <Frame title="Set up your clinic" intro="This creates the clinic and its owner account. It can only be done once.">
      {error ? <Banner tone="red">{error}</Banner> : null}
      <Input label="Setup code" value={f.setup_code} onChangeText={set('setup_code')} autoCapitalize="characters" autoCorrect={false} hint="Shown in the API window, and saved in backend/data/setup-code.txt." error={errors.setup_code} />
      <Input label="Clinic name" value={f.clinic_name} onChangeText={set('clinic_name')} error={errors.clinic_name} />
      <Input label="Clinic phone (optional)" value={f.clinic_phone} onChangeText={set('clinic_phone')} keyboardType="phone-pad" error={errors.clinic_phone} />
      <Input label="Clinic address (optional)" value={f.clinic_address} onChangeText={set('clinic_address')} error={errors.clinic_address} />
      <Input label="Your full name" value={f.full_name} onChangeText={set('full_name')} autoComplete="name" error={errors.full_name} />
      <Input label="Your email" value={f.email} onChangeText={set('email')} autoCapitalize="none" keyboardType="email-address" autoComplete="email" error={errors.email} />
      <Input label="Password" value={f.password} onChangeText={set('password')} secureTextEntry autoComplete="new-password" hint="At least 10 characters." error={errors.password} />
      <Input label="Password again" value={again} onChangeText={setAgain} secureTextEntry autoComplete="new-password" error={errors.again} onSubmitEditing={go} />
      <Toggle label="I also see patients" hint="Gives you a queue and access to clinical records." value={f.practices} onChange={set('practices')} />
      <Button title="Create clinic" onPress={go} busy={busy} />
    </Frame>
  );
}

export function ChangePasswordScreen() {
  const { refresh, signOut, user } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const { busy, submit } = useSubmit();
  const go = () => submit(async () => {
    if (next !== again) { setError('The two new passwords do not match.'); return; }
    try { await api.changePassword(current, next); await refresh(); } catch (e) { setError(messageOf(e)); }
  });
  return (
    <Frame title="Choose your own password" intro={`Welcome, ${user?.full_name}. Replace the temporary password before you start.`}>
      {error ? <Banner tone="red">{error}</Banner> : null}
      <Input label="Temporary password" value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
      <Input label="New password" value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" hint="At least 10 characters." />
      <Input label="New password again" value={again} onChangeText={setAgain} secureTextEntry autoComplete="new-password" onSubmitEditing={go} />
      <Button title="Save password" onPress={go} busy={busy} />
      <Button title="Sign out" tone="quiet" onPress={() => void signOut()} />
    </Frame>
  );
}

export function LockScreen() {
  const { unlock, signOut, user } = useAuth();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const { busy, submit } = useSubmit();
  const go = () => submit(async () => {
    setError('');
    try { await unlock(pin); } catch (e) { setPin(''); setError(e instanceof ApiError && e.status === 422 ? 'That PIN is not right.' : messageOf(e)); }
  });
  return (
    <Frame title="Screen locked" intro={`Signed in as ${user?.full_name}.`}>
      {error ? <Banner tone="red">{error}</Banner> : null}
      <Input label="PIN" value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, ''))} secureTextEntry keyboardType="number-pad" maxLength={6} autoFocus onSubmitEditing={go} />
      <Button title="Unlock" onPress={go} busy={busy} disabled={pin.length < 4} />
      <Button title="Sign out instead" tone="quiet" onPress={() => void signOut()} />
    </Frame>
  );
}

export function OfflineScreen() {
  const { start } = useAuth();
  return (
    <Frame title="The clinic server is not answering">
      <T>{`The app looked for it at ${API_URL}. Start the API, or check that this device is on the clinic's network.`}</T>
      <Button title="Try again" icon={RefreshCw} onPress={() => void start()} />
    </Frame>
  );
}
