import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { messageOf } from '@/api/client';

/**
 * Loads data for a screen, reloads when the screen regains focus, and optionally polls.
 * Polling pauses while the screen, tab or app is in the background.
 */
export function useQuery<T>(load: () => Promise<T>, deps: unknown[], options: { pollMs?: number; enabled?: boolean } = {}) {
  const { pollMs, enabled = true } = options;
  const [state, setState] = useState<{ data?: T; error?: string; updatedAt?: number }>({});
  const [refreshing, setRefreshing] = useState(false);
  const focused = useIsFocused();
  const latest = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const run = useCallback(async (quiet: boolean) => {
    const ticket = ++latest.current;
    if (!quiet) setRefreshing(true);
    try {
      const data = await loader.current();
      if (ticket === latest.current) setState({ data, updatedAt: Date.now() });
    } catch (e) {
      // Keep showing the last good data, with the error next to it.
      if (ticket === latest.current) setState((s) => ({ ...s, error: messageOf(e) }));
    } finally {
      if (ticket === latest.current) setRefreshing(false);
    }
  }, []);

  const key = JSON.stringify(deps);
  useEffect(() => {
    if (enabled && focused) void run(false);
  }, [key, enabled, focused, run]);

  useEffect(() => {
    if (!pollMs || !enabled || !focused) return;
    const visible = () => (Platform.OS === 'web' ? document.visibilityState === 'visible' : AppState.currentState === 'active');
    const timer = setInterval(() => { if (visible()) void run(true); }, pollMs);
    return () => clearInterval(timer);
  }, [pollMs, enabled, focused, run]);

  const reload = useCallback(() => run(false), [run]);
  const setData = useCallback((data: T) => { latest.current++; setRefreshing(false); setState({ data, updatedAt: Date.now() }); }, []);
  return { ...state, loading: enabled && state.data === undefined && !state.error, refreshing, reload, setData };
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, set] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => set(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Runs one save at a time, so a double tap cannot submit twice. */
export function useSubmit() {
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const submit = useCallback(async (work: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try { await work(); } finally { busyRef.current = false; setBusy(false); }
  }, []);
  return { busy, submit };
}
