/** Print layouts for receipts and prescriptions. All record text is escaped. */
import type { Clinic, Consultation, Invoice } from '@/types';
import { age, formatDateTime, formatDay } from '@/utils/dates';
import { methodName, sexName } from '@/utils/labels';
import { formatMoney } from '@/utils/money';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const lines = (v: string) => esc(v).replace(/\n/g, '<br>');

function sheet(clinic: Clinic, title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
  @page { size: A5; margin: 12mm; }
  * { box-sizing: border-box; } body { font: 11pt/1.45 Arial, Helvetica, sans-serif; color: #111; margin: 0; }
  header { display: flex; justify-content: space-between; gap: 8mm; border-bottom: 1.5pt solid #111; padding-bottom: 3mm; margin-bottom: 4mm; }
  h1 { font-size: 14pt; margin: 0 0 1mm; } h2 { font-size: 12pt; margin: 5mm 0 2mm; } p { margin: 0 0 1mm; }
  .r { text-align: right; } .muted { color: #444; font-size: 9.5pt; }
  table { width: 100%; border-collapse: collapse; } th, td { text-align: left; padding: 1.6mm 1mm; border-bottom: .5pt solid #999; vertical-align: top; }
  tr { break-inside: avoid; } th { font-size: 9.5pt; } .total td { font-weight: 700; border-bottom: 1pt solid #111; }
  footer { margin-top: 9mm; } .sign { margin-top: 14mm; text-align: right; }
  </style></head><body><header><div><h1>${esc(clinic.name)}</h1><p class="muted">${lines(clinic.address)}</p>
  <p class="muted">${esc([clinic.phone, clinic.email].filter(Boolean).join(', '))}</p>
  ${clinic.registration_no ? `<p class="muted">Registration ${esc(clinic.registration_no)}</p>` : ''}</div></header>${body}</body></html>`;
}

export function receiptHtml(clinic: Clinic, inv: Invoice): string {
  const live = inv.payments.filter((p) => !p.voided_at);
  const heading = inv.status === 'void' ? 'Void bill' : live.length ? 'Receipt' : 'Bill';
  return sheet(clinic, `${heading} ${inv.number}`, `
  <h2>${heading} ${esc(inv.number)}</h2>
  <p>${esc(inv.patient.full_name)} (${esc(inv.patient.code)})</p><p class="muted">Billed ${esc(formatDateTime(inv.created_at))}${inv.doctor_name ? `. Seen by ${esc(inv.doctor_name)}` : ''}</p>
  <table><tr><th>Item</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Amount</th></tr>
  ${inv.items.map((i) => `<tr><td>${esc(i.description)}</td><td class="r">${i.quantity}</td><td class="r">${formatMoney(i.unit_price)}</td><td class="r">${formatMoney(i.amount)}</td></tr>`).join('')}
  ${inv.discount ? `<tr><td colspan="3">Discount (${esc(inv.discount_reason)})</td><td class="r">−${formatMoney(inv.discount)}</td></tr>` : ''}
  <tr class="total"><td colspan="3">Total</td><td class="r">${formatMoney(inv.total)}</td></tr></table>
  ${live.length ? `<h2>Payments received</h2><table><tr><th>Receipt</th><th>Date</th><th>Method</th><th class="r">Amount</th></tr>
  ${live.map((p) => `<tr><td>${esc(p.receipt_number)}</td><td>${esc(formatDateTime(p.created_at))}</td><td>${esc(methodName[p.method])}${p.reference ? `<br><span class="muted">${esc(p.reference)}</span>` : ''}</td><td class="r">${formatMoney(p.amount)}</td></tr>`).join('')}</table>` : ''}
  <p style="margin-top:3mm"><strong>Balance due ${formatMoney(inv.balance)}</strong></p>
  ${live.some((p) => p.method !== 'cash') ? '<p class="muted">Card and UPI payments were recorded by clinic staff.</p>' : ''}
  <footer class="muted">${lines(clinic.receipt_footer)}</footer>`);
}

export function prescriptionHtml(clinic: Clinic, c: Consultation): string {
  const rx = c.prescription!;
  const p = c.patient;
  return sheet(clinic, `Prescription ${rx.number ?? 'draft'}`, `
  <p><strong>${esc(c.doctor.full_name)}</strong>${c.doctor.specialization ? `, ${esc(c.doctor.specialization)}` : ''}${c.doctor_registration_no ? `. Reg. ${esc(c.doctor_registration_no)}` : ''}</p>
  <p>${esc(p.full_name)} (${esc(p.code)}), ${esc(age(p.date_of_birth))}, ${esc(sexName[p.sex])}</p>
  <p class="muted">${rx.number ? `${esc(rx.number)}, ${esc(formatDateTime(rx.issued_at!))}` : 'DRAFT, not issued'}</p>
  ${p.clinical?.allergies ? `<p><strong>Allergies recorded:</strong> ${lines(p.clinical.allergies)}</p>` : ''}
  <h2>Prescription</h2><table><tr><th>#</th><th>Medicine</th><th>How to take</th><th>For</th></tr>
  ${rx.items.map((i, n) => `<tr><td>${n + 1}</td><td><strong>${esc(i.medicine)}</strong> ${esc(i.strength)}<br><span class="muted">${esc(i.form)}</span></td><td>${esc(i.dose)}, ${esc(i.frequency)}${i.instructions ? `<br><span class="muted">${esc(i.instructions)}</span>` : ''}</td><td>${esc(i.duration)}</td></tr>`).join('')}</table>
  ${rx.notes ? `<p style="margin-top:3mm">${lines(rx.notes)}</p>` : ''}
  ${c.follow_up_date || c.follow_up_advice ? `<h2>Follow-up</h2><p>${c.follow_up_date ? esc(formatDay(c.follow_up_date)) : ''} ${lines(c.follow_up_advice)}</p>` : ''}
  <p class="sign">Signature<br>${esc(c.doctor.full_name)}</p>`);
}
