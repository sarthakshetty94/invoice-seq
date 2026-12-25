import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { InvoiceSeq } from '../src/index.js';

const now = () => new Date('2026-06-10T06:00:00Z');

function book(database = ':memory:') {
  const seq = new InvoiceSeq(database, { now, actor: 'asha' });
  seq.addSeries('INV', 'INV/{FY}/{SEQ:4}');
  return seq;
}

test('series count independently', () => {
  const seq = book();
  seq.addSeries('RCPT', 'RC/{FY}/{SEQ:4}');
  assert.equal(seq.issue('INV').number, 'INV/2026-27/0001');
  assert.equal(seq.issue('RCPT').number, 'RC/2026-27/0001');
  assert.equal(seq.issue('INV').number, 'INV/2026-27/0002');
  assert.throws(() => seq.issue('NOPE'), { code: 'NO_SERIES' });
  assert.throws(() => seq.addSeries('inv', 'X/{FY2}/{SEQ}'), { code: 'SERIES_EXISTS' });
  assert.throws(() => seq.addSeries('X', 'inv/{FY}/{SEQ:4}'), { code: 'SERIES_EXISTS' });
});

test('two series whose formats overlap cannot issue the same number', () => {
  const seq = new InvoiceSeq(':memory:', { now });
  seq.addSeries('A', 'A/{FY2}/{SEQ:3}');
  seq.addSeries('B', 'a/{FY2}/00{SEQ}');
  assert.equal(seq.issue('A').number, 'A/26-27/001');
  assert.throws(() => seq.issue('B'), { code: 'NUMBER_TAKEN' }); // a/26-27/001, same but for case
  assert.equal(seq.verify().ok, true);
});

test('a full series refuses instead of issuing 17 characters', () => {
  const seq = new InvoiceSeq(':memory:', { now });
  seq.addSeries('INV', 'INV/{FY}/{SEQ:4}', { start: 9999 });
  assert.equal(seq.issue('INV').number, 'INV/2026-27/9999');
  assert.throws(() => seq.issue('INV'), { code: 'SERIES_FULL' });
  for (const start of [0, 1.5, 1_000_000, NaN]) {
    assert.throws(() => seq.addSeries('X', 'X/{FY}/{SEQ:4}', { start }), { code: 'BAD_START' });
  }
});

test('a void keeps its number and the next one carries on', () => {
  const seq = book();
  seq.issue('INV');
  seq.issue('INV');
  assert.throws(() => seq.void('INV/2026-27/0002', ' '), { code: 'NO_REASON' });
  const voided = seq.void('inv/2026-27/0002', 'wrong customer');
  assert.equal(voided.status, 'void');
  assert.equal(voided.voidReason, 'wrong customer');
  assert.equal(seq.issue('INV').number, 'INV/2026-27/0003');
  assert.throws(() => seq.void('INV/2026-27/0002', 'again'), { code: 'ALREADY_VOID' });
  assert.throws(() => seq.void('INV/2026-27/0099', 'x'), { code: 'NOT_FOUND' });
  assert.deepEqual(seq.list({ status: 'void' }).map((d) => d.seq), [2]);
  assert.equal(seq.verify().ok, true);
});

test('a ref makes retries safe, per series, and cannot revive a void number', () => {
  const seq = book();
  seq.addSeries('RCPT', 'RC/{FY}/{SEQ:4}');
  const first = seq.issue('INV', { ref: 'order-1' });
  let saves = 0;
  const again = seq.issue('INV', { ref: 'order-1' }, () => { saves += 1; });
  assert.deepEqual([first.reused, again.reused, again.number, saves], [false, true, first.number, 0]);
  assert.equal(seq.issue('RCPT', { ref: 'order-1' }).reused, false);
  seq.void(first.number, 'cancelled');
  assert.throws(() => seq.issue('INV', { ref: 'order-1' }), { code: 'REF_VOID' });
});

test('save() commits with the number, and a failure releases it', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE invoices (number TEXT, total INTEGER CHECK (total > 0))');
  const seq = book(db);
  const save = (total) => (doc) => db.prepare('INSERT INTO invoices VALUES (?, ?)').run(doc.number, total);
  seq.issue('INV', {}, save(100));
  assert.throws(() => seq.issue('INV', {}, save(-1)), /CHECK constraint/);
  assert.throws(() => seq.issue('INV', {}, async () => {}), { code: 'ASYNC_SAVE' });
  seq.issue('INV', {}, save(200));
  assert.deepEqual(db.prepare('SELECT number FROM invoices').all().map((r) => r.number), ['INV/2026-27/0001', 'INV/2026-27/0002']);
  assert.equal(seq.audit().filter((r) => r.action === 'issue').length, 2);
  assert.equal(seq.verify().ok, true);
});

test('inside the caller\'s own transaction, the caller\'s rollback releases the number', () => {
  const db = new DatabaseSync(':memory:');
  const seq = book(db);
  db.exec('BEGIN IMMEDIATE');
  assert.equal(seq.issue('INV').seq, 1);
  assert.throws(() => seq.issue('INV', { date: '2030-01-01' }), { code: 'FUTURE_DATE' });
  assert.equal(db.isTransaction, true); // a refused issue does not end the caller's transaction
  db.exec('ROLLBACK');
  assert.equal(seq.issue('INV').seq, 1);
  assert.equal(seq.verify().ok, true);
});

test('report groups unbroken runs and counts voids as cancelled', () => {
  const seq = book();
  for (const date of ['2026-04-30', '2026-05-02', '2026-05-03', '2026-06-01']) seq.issue('INV', { date });
  seq.issue('INV', { date: '2026-05-31', allowBackdate: true });
  seq.void('INV/2026-27/0003', 'typo');
  assert.deepEqual(seq.report('2026-05-01', '2026-05-31'), [
    { series: 'INV', from: 'INV/2026-27/0002', to: 'INV/2026-27/0003', total: 2, cancelled: 1, net: 1 },
    { series: 'INV', from: 'INV/2026-27/0005', to: 'INV/2026-27/0005', total: 1, cancelled: 0, net: 1 },
  ]);
  assert.throws(() => seq.report('2026-06-01', '2026-05-01'), { code: 'BAD_DATE' });
});

test('the audit log records who did what', () => {
  const seq = book();
  seq.issue('INV', { ref: 'order-1' });
  seq.void('INV/2026-27/0001', 'typo');
  assert.deepEqual(seq.audit().map((r) => [r.actor, r.action, r.number, r.detail.reason]), [
    ['asha', 'series.add', null, undefined],
    ['asha', 'issue', 'INV/2026-27/0001', undefined],
    ['asha', 'void', 'INV/2026-27/0001', 'typo'],
  ]);
});

test('triggers refuse direct edits', () => {
  const db = new DatabaseSync(':memory:');
  const seq = book(db);
  seq.issue('INV');
  for (const sql of [
    'DELETE FROM iseq_documents', 'UPDATE iseq_documents SET seq = 5', "UPDATE iseq_documents SET status = 'void', date = '2026-01-01'",
    'DELETE FROM iseq_audit', "UPDATE iseq_audit SET actor = 'x'", "UPDATE iseq_series SET format = 'x'", 'DELETE FROM iseq_series',
  ]) {
    assert.throws(() => db.exec(sql), /invoice-seq: /, sql);
  }
});

test('verify finds edits made after dropping the triggers', () => {
  const tamper = (sql) => {
    const db = new DatabaseSync(':memory:');
    const seq = book(db);
    for (let i = 0; i < 4; i += 1) seq.issue('INV');
    seq.void('INV/2026-27/0002', 'typo');
    assert.equal(seq.verify().ok, true);
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'").all()) db.exec(`DROP TRIGGER ${name}`);
    db.exec(sql);
    return seq.verify().problems.join('\n');
  };
  assert.match(tamper('DELETE FROM iseq_documents WHERE seq = 3'), /0003: in the audit log but missing[^]*expected sequence 3, found 4/);
  assert.match(tamper('DELETE FROM iseq_documents WHERE seq = 4'), /0004: in the audit log but missing/);
  assert.match(tamper("UPDATE iseq_documents SET date = '2026-01-01' WHERE seq = 1"), /date is "2026-01-01"/);
  assert.match(tamper("UPDATE iseq_documents SET status = 'issued', voided_at = NULL, void_reason = NULL"), /status is "issued"/);
  assert.match(tamper("UPDATE iseq_audit SET actor = 'someone' WHERE id = 3"), /row 3 does not match its hash/);
  assert.match(tamper('DELETE FROM iseq_audit WHERE id = 3'), /expected row 3, found row 4/);
  assert.match(tamper('DELETE FROM iseq_audit WHERE id = 6'), /void_reason is "typo"/);
  assert.match(tamper("UPDATE iseq_audit SET detail = '{' WHERE id = 3"), /row 3 is unreadable/);
});
