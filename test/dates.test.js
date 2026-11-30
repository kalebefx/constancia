process.env.TZ = 'America/Sao_Paulo';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { localDate, daysBetween, addDays } = await import('../src/dates.js');

test('localDate usa o dia local, não UTC (22:30 local = 01:30 UTC)', () => {
  assert.equal(localDate(new Date('2026-11-30T01:30:00Z')), '2026-11-29');
});

test('daysBetween', () => {
  assert.equal(daysBetween('2026-11-29', '2026-12-20'), 21);
  assert.equal(daysBetween('2026-12-20', '2026-11-29'), -21);
  assert.equal(daysBetween('2026-11-29', '2026-11-29'), 0);
});

test('addDays atravessa mês e ano', () => {
  assert.equal(addDays('2026-11-29', 1), '2026-11-30');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('localIsoTimestamp traz offset local', async () => {
  const { localIsoTimestamp } = await import('../src/dates.js');
  assert.equal(localIsoTimestamp(new Date('2026-11-29T18:42:10Z')), '2026-11-29T15:42:10-03:00');
});
