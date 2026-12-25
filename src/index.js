import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { assertDate, assertFinancialYear, financialYear, indiaDate } from './dates.js';
import { InvoiceSeqError } from './errors.js';
import { compileFormat } from './format.js';
import { SCHEMA } from './schema.js';
import { GENESIS, auditHash, findProblems } from './verify.js';

export { financialYear, indiaDate } from './dates.js';
export { InvoiceSeqError } from './errors.js';
export { checkNumber } from './format.js';

const SQLITE_BUSY = 5;

export class InvoiceSeq {
  #db;
  #ownsDb;
  #now;
  #actor;

  /**
   * @param {string | DatabaseSync} database  File path, or your app's own open connection.
   * @param {object} [options]
   * @param {string} [options.actor]      Name written to the audit log.
   * @param {boolean} [options.mustExist] Refuse to create a missing file (guards against a mistyped path).
   * @param {number} [options.timeout]    Milliseconds to wait for another process. Only for a file path.
   * @param {() => Date} [options.now]    Clock, for tests.
   */
  constructor(database, { actor = 'unknown', mustExist = false, timeout = 30_000, now = () => new Date() } = {}) {
    this.#ownsDb = typeof database === 'string';
    if (this.#ownsDb && mustExist && !existsSync(database)) {
      throw new InvoiceSeqError('NO_DATABASE', `No database at ${database}. Create it by adding a series first`);
    }
    this.#db = this.#ownsDb ? new DatabaseSync(database, { timeout }) : database;
    this.#now = now;
    this.#actor = actor;
    // Checked outside the lock first, so opening an existing database never waits for a writer.
    if (!this.#hasSchema()) {
      this.#write(() => {
        if (!this.#hasSchema()) this.#db.exec(SCHEMA);
      });
    }
  }

  /** Closes the connection if this object opened it. */
  close() {
    if (this.#ownsDb) this.#db.close();
  }

  /**
   * Add a series. It cannot be changed afterwards.
   * `start` continues an existing book part-way through `startFy` (default: the current financial year).
   */
  addSeries(name, format, { start = 1, startFy } = {}) {
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(name)) {
      throw new InvoiceSeqError('BAD_SERIES', 'Series name must be 1-32 letters, digits, "_" or "-"');
    }
    const { capacity, render } = compileFormat(format);
    if (!Number.isSafeInteger(start) || start < 1 || start > capacity) {
      throw new InvoiceSeqError('BAD_START', `Start must be a whole number from 1 to ${capacity}`);
    }
    return this.#write(() => {
      const fy = startFy === undefined ? financialYear(indiaDate(this.#now())) : assertFinancialYear(startFy);
      const clash = this.#db.prepare('SELECT name FROM iseq_series WHERE name = ? OR format = ?').get(name, format);
      if (clash) throw new InvoiceSeqError('SERIES_EXISTS', `Series ${clash.name} already uses that name or format`);
      this.#db.prepare('INSERT INTO iseq_series VALUES (?, ?, ?, ?)').run(name, format, start, fy);
      this.#log('series.add', name, null, { format, start, startFy: fy });
      return { name, format, start, startFy: fy, capacity, first: render(fy, start) };
    });
  }

  series() {
    return this.#db.prepare('SELECT * FROM iseq_series ORDER BY name').all()
      .map((s) => ({ name: s.name, format: s.format, start: s.start_seq, startFy: s.start_fy, capacity: compileFormat(s.format).capacity }));
  }

  /**
   * Issue the next number.
   *
   * `save(document)` runs inside the same transaction: if it throws, the number is not used.
   * It must be synchronous and must write through the same connection.
   * With `ref`, a retry returns the number already issued (`reused: true`) and does not call `save`.
   *
   * @param {string} seriesName
   * @param {{date?: string, ref?: string, allowBackdate?: boolean}} [options]
   * @param {(document: object) => void} [save]
   */
  issue(seriesName, { date, ref, allowBackdate = false } = {}, save) {
    if (date !== undefined) assertDate(date);
    if (ref !== undefined && (typeof ref !== 'string' || ref === '')) {
      throw new InvoiceSeqError('BAD_REF', 'Ref must be a non-empty string');
    }
    return this.#write(() => {
      const series = this.#db.prepare('SELECT * FROM iseq_series WHERE name = ?').get(seriesName);
      if (!series) throw new InvoiceSeqError('NO_SERIES', `No series called ${seriesName}`);

      if (ref !== undefined) {
        const existing = this.#db.prepare('SELECT * FROM iseq_documents WHERE series = ? AND ref = ?').get(series.name, ref);
        if (existing?.status === 'void') {
          throw new InvoiceSeqError('REF_VOID', `Ref ${ref} was issued as ${existing.number}, which is void. Use a new ref`);
        }
        if (existing) return { ...toDocument(existing), reused: true };
      }

      // The clock is read while holding the lock, so waiting across midnight cannot use the old day.
      const now = this.#now();
      const today = indiaDate(now);
      const day = date ?? today;
      if (day > today) throw new InvoiceSeqError('FUTURE_DATE', `${day} is after today (${today} in India)`);
      const fy = financialYear(day);

      const last = this.#db.prepare('SELECT MAX(seq) AS seq, MAX(date) AS date FROM iseq_documents WHERE series = ? AND fy = ?')
        .get(series.name, fy);
      if (last.date > day && !allowBackdate) {
        throw new InvoiceSeqError('BACKDATED', `${day} is before ${last.date}, the latest date already in ${series.name} ${fy}. Allow backdating to issue it anyway`);
      }

      const seq = last.seq === null ? (series.start_fy === fy ? series.start_seq : 1) : last.seq + 1;
      const { capacity, render } = compileFormat(series.format);
      if (seq > capacity) {
        throw new InvoiceSeqError('SERIES_FULL', `Series ${series.name} has used all ${capacity} numbers that fit in 16 characters for ${fy}. Add another series`);
      }
      const number = render(fy, seq);
      if (this.#find(number)) {
        throw new InvoiceSeqError('NUMBER_TAKEN', `${number} was already issued by another series with an overlapping format`);
      }

      this.#db.prepare('INSERT INTO iseq_documents (number, series, fy, seq, date, ref, issued_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(number, series.name, fy, seq, day, ref ?? null, now.toISOString());
      this.#log('issue', series.name, number, { fy, seq, date: day, ref: ref ?? null }, now);

      const document = this.get(number);
      if (typeof save?.(document)?.then === 'function') {
        throw new InvoiceSeqError('ASYNC_SAVE', 'save() must be synchronous, otherwise the number is committed before your data');
      }
      return { ...document, reused: false };
    });
  }

  /** Void a number. It stays in the book and is never issued again. */
  void(number, reason) {
    if (typeof reason !== 'string' || reason.trim() === '') {
      throw new InvoiceSeqError('NO_REASON', 'A void needs a reason');
    }
    return this.#write(() => {
      const existing = this.get(number);
      if (existing.status === 'void') {
        throw new InvoiceSeqError('ALREADY_VOID', `${existing.number} is already void: ${existing.voidReason}`);
      }
      const now = this.#now();
      this.#db.prepare("UPDATE iseq_documents SET status = 'void', voided_at = ?, void_reason = ? WHERE number = ?")
        .run(now.toISOString(), reason, existing.number);
      this.#log('void', existing.series, existing.number, { reason }, now);
      return this.get(existing.number);
    });
  }

  get(number) {
    const row = this.#find(number);
    if (!row) throw new InvoiceSeqError('NOT_FOUND', `${number} was never issued`);
    return toDocument(row);
  }

  list({ series, fy, status } = {}) {
    return this.#db.prepare(`SELECT * FROM iseq_documents
      WHERE (:series IS NULL OR series = :series) AND (:fy IS NULL OR fy = :fy) AND (:status IS NULL OR status = :status)
      ORDER BY fy, series, seq`)
      .all({ series: series ?? null, fy: fy ?? null, status: status ?? null })
      .map(toDocument);
  }

  /**
   * Documents dated in a period, in the shape of GSTR-1 table 13:
   * one row per unbroken run of numbers, with total, cancelled and net issued.
   */
  report(from, to) {
    assertDate(from);
    assertDate(to);
    if (from > to) throw new InvoiceSeqError('BAD_DATE', `${from} is after ${to}`);
    const rows = this.#db.prepare('SELECT * FROM iseq_documents WHERE date BETWEEN ? AND ? ORDER BY series, fy, seq').all(from, to);
    const runs = [];
    let previous;
    for (const row of rows) {
      const continues = previous && previous.series === row.series && previous.fy === row.fy && previous.seq + 1 === row.seq;
      if (!continues) runs.push({ series: row.series, from: row.number, to: row.number, total: 0, cancelled: 0, net: 0 });
      const run = runs.at(-1);
      run.to = row.number;
      run.total += 1;
      run[row.status === 'void' ? 'cancelled' : 'net'] += 1;
      previous = row;
    }
    return runs;
  }

  audit() {
    return this.#db.prepare('SELECT * FROM iseq_audit ORDER BY id').all()
      .map((row) => ({ ...row, detail: JSON.parse(row.detail) }));
  }

  /** Replay the audit log against the tables and check every series for gaps. */
  verify() {
    const read = () => ({
      series: this.#db.prepare('SELECT * FROM iseq_series').all(),
      documents: this.#db.prepare('SELECT * FROM iseq_documents').all(),
      audit: this.#db.prepare('SELECT * FROM iseq_audit ORDER BY id').all(),
    });
    // One transaction, so a number issued between the reads is not reported as a mismatch.
    const snapshot = this.#transaction('BEGIN', read);
    const problems = findProblems(snapshot);
    return {
      ok: problems.length === 0,
      problems,
      documents: snapshot.documents.length,
      auditRows: snapshot.audit.length,
      head: snapshot.audit.at(-1)?.hash ?? GENESIS,
    };
  }

  #hasSchema() {
    return this.#db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'iseq_audit'").get() !== undefined;
  }

  #find(number) {
    return this.#db.prepare('SELECT * FROM iseq_documents WHERE number = ?').get(number);
  }

  #log(action, series, number, detail, now = this.#now()) {
    const last = this.#db.prepare('SELECT id, hash FROM iseq_audit ORDER BY id DESC LIMIT 1').get();
    const row = {
      id: (last?.id ?? 0) + 1, at: now.toISOString(), actor: this.#actor, action, series, number, detail: JSON.stringify(detail),
    };
    this.#db.prepare('INSERT INTO iseq_audit VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(row.id, row.at, row.actor, row.action, row.series, row.number, row.detail, auditHash(last?.hash ?? GENESIS, row));
  }

  // IMMEDIATE takes the write lock before the first read, so two processes cannot both read the same "last number".
  #write(work) {
    return this.#transaction('BEGIN IMMEDIATE', work);
  }

  /** Runs `work` in a transaction, or in a savepoint when the caller already opened one. */
  #transaction(begin, work) {
    const nested = this.#db.isTransaction;
    try {
      this.#db.exec(nested ? 'SAVEPOINT iseq' : begin);
      const result = work();
      this.#db.exec(nested ? 'RELEASE iseq' : 'COMMIT');
      return result;
    } catch (error) {
      // SQLite rolls back by itself on some errors (a full disk, for example).
      if (this.#db.isTransaction) {
        if (!nested) this.#db.exec('ROLLBACK');
        else this.#db.exec('ROLLBACK TO iseq; RELEASE iseq');
      }
      if ((error.errcode & 0xff) === SQLITE_BUSY) {
        throw new InvoiceSeqError('BUSY', 'The database is locked by another process. No number was issued, try again');
      }
      throw error;
    }
  }
}

function toDocument(row) {
  return {
    number: row.number, series: row.series, fy: row.fy, seq: row.seq, date: row.date, status: row.status,
    ref: row.ref, issuedAt: row.issued_at, voidedAt: row.voided_at, voidReason: row.void_reason,
  };
}
