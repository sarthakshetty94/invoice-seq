import { createHash } from 'node:crypto';
import { compileFormat } from './format.js';

export const GENESIS = '0'.repeat(64);

/** Hash of one audit row, chained to the row before it. */
export function auditHash(previous, row) {
  const body = JSON.stringify([row.id, row.at, row.actor, row.action, row.series, row.number, row.detail]);
  return createHash('sha256').update(`${previous}\n${body}`).digest('hex');
}

const DOCUMENT_FIELDS = ['series', 'fy', 'seq', 'date', 'ref', 'status', 'issued_at', 'voided_at', 'void_reason'];

/**
 * Replay the audit log and compare the result with the tables.
 * Returns a list of problems, empty when everything agrees.
 */
export function findProblems({ series, documents, audit }) {
  const problems = [];
  const expectedSeries = new Map();
  const expectedDocuments = new Map();

  let previous = GENESIS;
  audit.forEach((row, index) => {
    if (row.id !== index + 1) problems.push(`audit log: expected row ${index + 1}, found row ${row.id}`);
    if (auditHash(previous, row) !== row.hash) problems.push(`audit log: row ${row.id} does not match its hash`);
    previous = row.hash;

    let detail;
    try {
      detail = JSON.parse(row.detail);
    } catch {
      problems.push(`audit log: row ${row.id} is unreadable`);
      return;
    }
    if (row.action === 'series.add') {
      expectedSeries.set(row.series, { format: detail.format, start_seq: detail.start, start_fy: detail.startFy });
    } else if (row.action === 'issue') {
      expectedDocuments.set(row.number, {
        series: row.series, fy: detail.fy, seq: detail.seq, date: detail.date, ref: detail.ref,
        status: 'issued', issued_at: row.at, voided_at: null, void_reason: null,
      });
    } else if (row.action === 'void' && expectedDocuments.has(row.number)) {
      Object.assign(expectedDocuments.get(row.number), {
        status: 'void', voided_at: row.at, void_reason: detail.reason,
      });
    } else {
      problems.push(`audit log: row ${row.id} is an unexpected "${row.action}"`);
    }
  });

  compare('series', expectedSeries, new Map(series.map((s) => [s.name, s])), ['format', 'start_seq', 'start_fy'], problems);
  compare('number', expectedDocuments, new Map(documents.map((d) => [d.number, d])), DOCUMENT_FIELDS, problems);

  // Continuity is checked on the documents themselves, not inferred from the log.
  const seriesByName = new Map(series.map((s) => [s.name, s]));
  const nextSeq = new Map();
  const ordered = [...documents].sort((a, b) => a.seq - b.seq);
  for (const doc of ordered) {
    const owner = seriesByName.get(doc.series);
    if (!owner) continue; // already reported by compare()
    const key = `${doc.series} ${doc.fy}`;
    const expected = nextSeq.get(key) ?? (owner.start_fy === doc.fy ? owner.start_seq : 1);
    if (doc.seq !== expected) problems.push(`series ${key}: expected sequence ${expected}, found ${doc.seq}`);
    if (compileFormat(owner.format).render(doc.fy, doc.seq) !== doc.number) {
      problems.push(`number ${doc.number}: does not match the format of series ${doc.series}`);
    }
    nextSeq.set(key, doc.seq + 1);
  }
  return problems;
}

function compare(kind, expected, actual, fields, problems) {
  for (const [key, want] of expected) {
    const have = actual.get(key);
    if (!have) {
      problems.push(`${kind} ${key}: in the audit log but missing from the table`);
      continue;
    }
    for (const field of fields) {
      if (have[field] !== want[field]) {
        problems.push(`${kind} ${key}: ${field} is ${JSON.stringify(have[field])}, the audit log says ${JSON.stringify(want[field])}`);
      }
    }
  }
  for (const key of actual.keys()) {
    if (!expected.has(key)) problems.push(`${kind} ${key}: not in the audit log`);
  }
}
