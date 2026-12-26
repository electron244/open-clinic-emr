/** Dates are shown in the clinic's time zone, not the device's. */
let zone = 'Asia/Kolkata';
export const setClinicZone = (tz: string) => { zone = tz; };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parts(at: Date, tz = zone) {
  const out: Record<string, number> = {};
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  for (const p of f.formatToParts(at)) if (p.type !== 'literal') out[p.type] = Number(p.value);
  return out as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}
const pad = (n: number) => String(n).padStart(2, '0');

export function today(): string {
  const p = parts(new Date());
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
export function isDay(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) && addDays(text, 0) === text;
}
/** 2026-12-26 -> 26 Dec 2026 */
export function formatDay(day: string, weekday = false): string {
  const [y, m, d] = day.split('-').map(Number);
  const w = weekday ? `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ` : '';
  return `${w}${d} ${MONTHS[m - 1]} ${y}`;
}
export function dayOf(iso: string): string {
  const p = parts(new Date(iso));
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}
export function formatTime(iso: string): string {
  const p = parts(new Date(iso));
  return `${p.hour % 12 || 12}:${pad(p.minute)} ${p.hour < 12 ? 'am' : 'pm'}`;
}
export const formatDateTime = (iso: string) => `${formatDay(dayOf(iso))}, ${formatTime(iso)}`;

export function age(dob: string): string {
  const [y, m, d] = dob.split('-').map(Number);
  const [ty, tm, td] = today().split('-').map(Number);
  let months = (ty - y) * 12 + tm - m - (td < d ? 1 : 0);
  if (months < 0) months = 0;
  return months < 24 ? `${months} months` : `${Math.floor(months / 12)} years`;
}
export function minutesSince(iso: string): string {
  const n = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return n < 60 ? `${n} min` : `${Math.floor(n / 60)} h ${n % 60} min`;
}
/** A wall-clock time in the clinic, as an absolute instant. */
export function clinicTime(day: string, time: string, tz = zone): string | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time.trim());
  if (!m || !isDay(day)) return null;
  const [y, mo, d] = day.split('-').map(Number);
  const wanted = Date.UTC(y, mo - 1, d, Number(m[1]), Number(m[2]));
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const p = parts(new Date(guess), tz);
    guess += wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  }
  return new Date(guess).toISOString();
}
export function clockInput(iso: string): string {
  const p = parts(new Date(iso));
  return `${pad(p.hour)}:${pad(p.minute)}`;
}
