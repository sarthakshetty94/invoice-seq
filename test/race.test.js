import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { InvoiceSeq } from '../src/index.js';
import { tempDb } from './helpers/temp.js';

const run = promisify(execFile);
const helper = (name) => join(import.meta.dirname, 'helpers', name);
const cli = join(import.meta.dirname, '..', 'bin', 'invoice-seq.js');

test('8 processes issuing 50 numbers each, with failed saves mixed in, leave no gap and no duplicate', async (t) => {
  const file = tempDb(t);
  const seq = new InvoiceSeq(file);
  t.after(() => seq.close());
  seq.addSeries('INV', 'INV/{FY}/{SEQ:4}');

  const outputs = await Promise.all(
    Array.from({ length: 8 }, () => run(process.execPath, [helper('issue-many.js'), file, '50'])),
  );
  const perProcess = outputs.map((o) => JSON.parse(o.stdout));
  const seqs = perProcess.flat().map((n) => Number(n.slice(-4))).sort((a, b) => a - b);
  assert.deepEqual(seqs, Array.from({ length: 400 }, (_, i) => i + 1));
  assert.deepEqual(seq.verify().problems, []);

  // Guard against the test passing only because the processes ran one after another.
  const pids = seq.audit().filter((r) => r.action === 'issue').map((r) => r.actor);
  const handovers = pids.filter((pid, i) => i > 0 && pid !== pids[i - 1]).length;
  assert.ok(handovers > 50, `processes barely overlapped (${handovers} handovers)`);
  t.diagnostic(`${handovers} handovers between processes`);
});

test('processes racing to create the same database and series agree on one', async (t) => {
  const file = tempDb(t);
  const results = await Promise.allSettled(
    Array.from({ length: 6 }, () => run(process.execPath, [cli, 'series', 'add', 'INV', 'INV/{FY}/{SEQ:4}', '--db', file])),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  for (const r of results.filter((x) => x.status === 'rejected')) assert.match(r.reason.stderr, /already uses that name/);
  const seq = new InvoiceSeq(file);
  t.after(() => seq.close());
  assert.equal(seq.verify().ok, true);
});

test('concurrent retries with the same ref get the same number', async (t) => {
  const file = tempDb(t);
  const seq = new InvoiceSeq(file);
  t.after(() => seq.close());
  seq.addSeries('INV', 'INV/{FY}/{SEQ:4}');
  const outputs = await Promise.all(
    Array.from({ length: 6 }, () => run(process.execPath, [cli, 'next', 'INV', '--ref', 'order-1', '--db', file])),
  );
  assert.equal(new Set(outputs.map((o) => o.stdout)).size, 1);
  assert.equal(seq.list().length, 1);
});

test('a process killed before commit does not burn its number', { skip: process.platform === 'win32' }, (t) => {
  const file = tempDb(t);
  const seq = new InvoiceSeq(file);
  t.after(() => seq.close());
  seq.addSeries('INV', 'INV/{FY}/{SEQ:4}');
  seq.issue('INV');

  const child = spawnSync(process.execPath, [helper('die-mid-issue.js'), file], { encoding: 'utf8' });
  assert.equal(child.signal, 'SIGKILL');
  assert.match(child.stdout, /0002$/);

  assert.equal(seq.issue('INV').number, child.stdout);
  assert.deepEqual(seq.verify().problems, []);
});

test('a locked database is reported as BUSY and uses no number', (t) => {
  const file = tempDb(t);
  const holder = new InvoiceSeq(file);
  t.after(() => holder.close());
  holder.addSeries('INV', 'INV/{FY}/{SEQ:4}');
  const waiter = new InvoiceSeq(file, { timeout: 50 });
  t.after(() => waiter.close());
  holder.issue('INV', {}, () => {
    assert.throws(() => waiter.issue('INV'), { code: 'BUSY' });
  });
  assert.equal(waiter.issue('INV').seq, 2);
});
