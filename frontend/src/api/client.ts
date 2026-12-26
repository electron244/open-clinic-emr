import Constants from 'expo-constants';
import { Platform } from 'react-native';

function defaultBase(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return `${window.location.protocol}//${window.location.hostname}:8000`;
  // In Expo Go, the API is assumed to run on the computer that serves the app.
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:8000`;
}
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || defaultBase()).replace(/\/$/, '');

export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, string>;
  details: Record<string, unknown>;
  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}, details: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.details = details;
  }
}
export const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');

let token: string | null = null;
let onSessionLost: (message: string) => void = () => {};
export const setToken = (t: string | null) => { token = t; };
export const setSessionLostHandler = (fn: typeof onSessionLost) => { onSessionLost = fn; };

type Query = Record<string, string | number | boolean | null | undefined>;

export async function request<T>(method: string, path: string, body?: unknown, query: Query = {}): Promise<T> {
  const qs = Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
  const sent = token;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${API_URL}/api${path}${qs ? `?${qs}` : ''}`, {
      method,
      signal: abort.signal,
      headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(sent && { Authorization: `Bearer ${sent}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    text = await res.text();
  } catch {
    throw new ApiError(0, 'offline', method === 'GET'
      ? 'Cannot reach the clinic server. Check that it is running and that you are on the same network.'
      : 'Cannot reach the clinic server, so it is not certain this was saved. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
  }
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* handled below */ }
  if (res.ok) return data as T;
  const err = data?.error ?? {};
  const message: string = err.message ?? 'The server could not complete this.';
  if (res.status === 401 && sent && sent === token) onSessionLost(message);
  const fields = Object.fromEntries((err.fields ?? []).map((f: { field: string; message: string }) => [f.field, f.message]));
  throw new ApiError(res.status, err.code ?? 'server_error', message, fields, err.details);
}
