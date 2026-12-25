import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InvoiceSeq, financialYear, indiaDate } from '../src/index.js';

function book(iso) {
  const clock = { now: new Date(iso) };
  const seq = new InvoiceSeq(':memory:', { now: () => clock.now });
  seq.addSeries('INV', 'INV/{FY}/{SEQ:4}');
  return { seq, clock };
}

test('financial year boundaries', () => {
  assert.equal(financialYear('2026-03-31'), '2025-26');
  assert.equal(financialYear('2026-04-01'), '2026-27');
  assert.equal(financialYear('2027-01-01'), '2026-27');
  assert.equal(financialYear('2099-04-01'), '2099-00');
  assert.throws(() => financialYear('2026-02-30'), { code: 'BAD_DATE' });
  assert.throws(() => financialYear('01-04-2026'), { code: 'BAD_DATE' });
});

test('the counter restarts at midnight in India, not midnight UTC', () => {
  const { seq, clock } = book('2026-03-31T18:29:59Z'); // 23:59:59 IST
  assert.equal(indiaDate(clock.now), '2026-03-31');
  assert.equal(seq.issue('INV').number, 'INV/2025-26/0001');
  assert.equal(seq.issue('INV').number, 'INV/2025-26/0002');
  clock.now = new Date('2026-03-31T18:30:00Z'); // 00:00:00 IST, still March in UTC
  assert.equal(seq.issue('INV').number, 'INV/2026-27/0001');
  assert.equal(seq.verify().ok, true);
});

test('a 31 March invoice entered in April continues the old year', () => {
  const { seq, clock } = book('2026-03-30T06:00:00Z');
  seq.issue('INV');
  clock.now = new Date('2026-04-02T06:00:00Z');
  assert.equal(seq.issue('INV').number, 'INV/2026-27/0001');
  assert.equal(seq.issue('INV', { date: '2026-03-31' }).number, 'INV/2025-26/0002');
  assert.equal(seq.issue('INV').number, 'INV/2026-27/0002');
  assert.equal(seq.verify().ok, true);
});

test('a start number applies only to its own financial year', () => {
  const { seq, clock } = book('2025-12-01T06:00:00Z');
  const added = seq.addSeries('SHOP', 'S/{FY2}/{SEQ:4}', { start: 312 });
  assert.equal(added.first, 'S/25-26/0312');
  assert.equal(seq.issue('SHOP').number, 'S/25-26/0312');
  assert.equal(seq.issue('SHOP').number, 'S/25-26/0313');
  clock.now = new Date('2026-04-01T06:00:00Z');
  assert.equal(seq.issue('SHOP').number, 'S/26-27/0001');
  assert.equal(seq.verify().ok, true);
});

test('future and out-of-order dates are refused unless backdating is allowed', () => {
  const { seq } = book('2026-06-10T06:00:00Z');
  assert.throws(() => seq.issue('INV', { date: '2026-06-11' }), { code: 'FUTURE_DATE' });
  seq.issue('INV');
  assert.throws(() => seq.issue('INV', { date: '2026-06-09' }), { code: 'BACKDATED' });
  assert.equal(seq.issue('INV', { date: '2026-06-09', allowBackdate: true }).seq, 2);
  // The latest date is still 10 June, even though the last number is dated the 9th.
  assert.throws(() => seq.issue('INV', { date: '2026-06-09' }), { code: 'BACKDATED' });
  assert.equal(seq.verify().ok, true);
});
