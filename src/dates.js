import { InvoiceSeqError } from './errors.js';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // India has one timezone and no daylight saving

/** Calendar date in India, YYYY-MM-DD, whatever timezone the server is in. */
export function indiaDate(now = new Date()) {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Returns the date unchanged, or throws if it is not a real YYYY-MM-DD date. */
export function assertDate(date) {
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const parsed = new Date(`${date}T00:00:00Z`);
    // The round trip rejects dates like 2026-02-30, which Date would roll into March.
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date) return date;
  }
  throw new InvoiceSeqError('BAD_DATE', `Not a valid YYYY-MM-DD date: ${date}`);
}

/** April-March financial year of a date: '2026-03-31' -> '2025-26', '2026-04-01' -> '2026-27'. */
export function financialYear(date) {
  assertDate(date);
  const year = Number(date.slice(0, 4));
  const start = Number(date.slice(5, 7)) >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function assertFinancialYear(fy) {
  const match = /^(\d{4})-(\d{2})$/.exec(fy);
  if (!match || Number(match[2]) !== (Number(match[1]) + 1) % 100) {
    throw new InvoiceSeqError('BAD_FY', `Not a financial year like 2026-27: ${fy}`);
  }
  return fy;
}
