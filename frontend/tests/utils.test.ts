import assert from 'node:assert/strict';
import test from 'node:test';

import { addDays, age, clinicTime, formatDay, formatTime, isDay, setClinicZone, today } from '../src/utils/dates.ts';
import { formatMoney, moneyInput, parseMoney } from '../src/utils/money.ts';

test('rupee text becomes exact paise', () => {
  assert.equal(parseMoney('1,250.50'), 125050);
  assert.equal(parseMoney('0.1'), 10);
  assert.equal(parseMoney('19.99'), 1999);
  for (const bad of ['', '-5', '1.234', 'abc', '1e3', '12345678']) assert.equal(parseMoney(bad), null, bad);
});
test('amounts use Indian grouping', () => {
  assert.equal(formatMoney(50000), '₹500');
  assert.equal(formatMoney(12345678), '₹1,23,456.78');
  assert.equal(formatMoney(1000000000), '₹1,00,00,000');
  assert.equal(formatMoney(-150000), '−₹1,500');
  assert.equal(parseMoney(moneyInput(125050)), 125050);
});
test('clinic times ignore the device time zone', () => {
  setClinicZone('Asia/Kolkata');
  assert.equal(clinicTime('2026-12-26', '09:30'), '2026-12-26T04:00:00.000Z');
  assert.equal(clinicTime('2026-07-01', '09:00', 'America/New_York'), '2026-07-01T13:00:00.000Z');
  assert.equal(clinicTime('2026-12-26', '25:00'), null);
  assert.equal(formatTime('2026-12-26T18:30:00Z'), '12:00 am');
});
test('calendar helpers', () => {
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(isDay('2026-02-30'), false);
  assert.equal(formatDay('2026-12-26', true), 'Sat 26 Dec 2026');
  assert.equal(age(today()), '0 months');
  assert.equal(age(addDays(today(), -365 * 30 - 10)), '30 years');
});
