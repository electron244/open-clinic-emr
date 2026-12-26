import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { api } from '@/api';
import { ApiError, setSessionLostHandler, setToken } from '@/api/client';
import type { Role, Session, User } from '@/types';
import { getItem, setItem } from '@/utils/storage';

const TOKEN = 'openclinic.session';
const LOCKED = 'openclinic.locked';
const LOCK_AFTER_MS = 5 * 60 * 1000;

type Status = 'loading' | 'offline' | 'setup' | 'signed_out' | 'signed_in';
interface Auth {
  status: Status; session: Session | null; user: User | null; notice: string; demoAvailable: boolean; locked: boolean;
  start: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  demoSignIn: (role: Role) => Promise<void>;
  setup: (body: Record<string, unknown>) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  lock: () => void;
  unlock: (pin: string) => Promise<void>;
}
const Ctx = createContext<Auth | null>(null);
export const useAuth = () => useContext(Ctx)!;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [session, setSession] = useState<Session | null>(null);
  const [notice, setNotice] = useState('');
  const [demoAvailable, setDemo] = useState(false);
  const [locked, setLocked] = useState(false);
  const lastTouch = useRef(Date.now());

  const accept = useCallback(async (s: Session & { token: string }) => {
    setToken(s.token);
    await Promise.all([setItem(TOKEN, s.token), setItem(LOCKED, null)]);
    lastTouch.current = Date.now();
    setNotice('');
    setLocked(false);
    setSession(s);
    setStatus('signed_in');
  }, []);

  const clear = useCallback(async (message = '') => {
    setToken(null);
    setSession(null);
    setLocked(false);
    setNotice(message);
    setStatus('signed_out');
    await Promise.all([setItem(TOKEN, null), setItem(LOCKED, null)]);
  }, []);

  const start = useCallback(async () => {
    setStatus('loading');
    try {
      const s = await api.setupStatus();
      setDemo(s.demo_mode);
      if (s.setup_required) { setStatus('setup'); return; }
      const saved = await getItem(TOKEN);
      if (!saved) { setStatus('signed_out'); return; }
      setToken(saved);
      const me = await api.me();
      setLocked(me.has_pin && (await getItem(LOCKED)) === '1');
      setSession(me);
      setStatus('signed_in');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) await clear('Your session ended. Sign in again.');
      else setStatus('offline');
    }
  }, [clear]);

  useEffect(() => {
    setSessionLostHandler((m) => { void clear(m === 'Sign in to continue.' ? 'Your session ended. Sign in again.' : m); });
    void start();
  }, [start, clear]);

  const hasPin = !!session?.has_pin;
  const lock = useCallback(() => { if (hasPin) { setLocked(true); void setItem(LOCKED, '1'); } }, [hasPin]);

  // Lock an unattended screen when this person has set a PIN.
  useEffect(() => {
    if (!hasPin) return;
    const touch = () => { lastTouch.current = Date.now(); };
    const timer = setInterval(() => { if (Date.now() - lastTouch.current > LOCK_AFTER_MS) lock(); }, 10000);
    if (Platform.OS === 'web') {
      const events = ['pointerdown', 'keydown'];
      events.forEach((n) => window.addEventListener(n, touch));
      return () => { clearInterval(timer); events.forEach((n) => window.removeEventListener(n, touch)); };
    }
    const sub = AppState.addEventListener('change', (s) => { if (s === 'background') lock(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [hasPin, lock]);

  const value = useMemo<Auth>(() => ({
    status, session, user: session?.user ?? null, notice, demoAvailable, locked, start, lock,
    signIn: async (email, password) => accept(await api.login(email.trim(), password)),
    demoSignIn: async (role) => accept(await api.demoLogin(role)),
    setup: async (body) => accept(await api.setup(body)),
    signOut: async () => {
      try { await api.logout(); } catch { /* the local session is cleared either way */ }
      await clear();
      // The next person starts at the front page, not on the record this person had open.
      if (Platform.OS === 'web') window.history.replaceState(null, '', '/');
    },
    refresh: async () => setSession(await api.me()),
    unlock: async (pin) => {
      await api.verifyPin(pin);
      lastTouch.current = Date.now();
      setLocked(false);
      await setItem(LOCKED, null);
    },
  }), [status, session, notice, demoAvailable, locked, start, lock, accept, clear]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
