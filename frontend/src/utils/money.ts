/** Money travels as integer paise. Parsing works on text, so no floating-point rounding is involved. */
export function formatMoney(paise: number): string {
  const sign = paise < 0 ? '−' : '';
  const abs = Math.abs(paise);
  const rupees = String(Math.floor(abs / 100));
  const head = rupees.length > 3 ? rupees.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '';
  const cents = abs % 100;
  return `${sign}₹${head}${rupees.slice(-3)}${cents ? '.' + String(cents).padStart(2, '0') : ''}`;
}

/** "1,250.5" -> 125050. Returns null when the text is not a valid positive amount. */
export function parseMoney(text: string): number | null {
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text.replace(/[,\s₹]/g, ''));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}

export const moneyInput = (paise: number) => (paise % 100 ? (paise / 100).toFixed(2) : String(paise / 100));
