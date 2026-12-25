import { InvoiceSeqError } from './errors.js';

/** CGST Rules, rule 46(b): at most sixteen characters. */
export const MAX_LENGTH = 16;

/**
 * Check any document number against rule 46(b).
 * `problems` break the rule. `warnings` are allowed by the rule but rejected by the
 * e-invoice portal (IRP), whose schema wants the first character to be a letter or 1-9.
 */
export function checkNumber(number) {
  const problems = [];
  const warnings = [];
  if (number.length === 0) problems.push('is empty');
  if (number.length > MAX_LENGTH) problems.push(`is ${number.length} characters, the limit is ${MAX_LENGTH}`);
  if (/[^A-Za-z0-9/-]/.test(number)) problems.push('may only contain A-Z, a-z, 0-9, "/" and "-"');
  if (/^[0/-]/.test(number)) warnings.push('starts with "0", "/" or "-", which the e-invoice portal rejects');
  return { valid: problems.length === 0, problems, warnings };
}

const FY_TOKENS = {
  '{FY}': (fy) => fy, //                                2026-27
  '{FY2}': (fy) => fy.slice(2), //                      26-27
  '{FY4}': (fy) => fy.slice(2, 4) + fy.slice(5), //     2627
};

const bad = (message) => new InvoiceSeqError('BAD_FORMAT', message);

/**
 * Compile a format such as 'INV/{FY}/{SEQ:4}'.
 * Everything that can be wrong with a format is reported here, before a number is issued.
 */
export function compileFormat(format) {
  if (typeof format !== 'string') throw bad('Format must be a string');
  const tokens = format.match(/\{[^{}]*\}/g) ?? [];
  const fyTokens = tokens.filter((t) => Object.hasOwn(FY_TOKENS, t));
  const seqTokens = tokens.filter((t) => /^\{SEQ(:[1-9]\d?)?\}$/.test(t));
  const unknown = tokens.find((t) => !fyTokens.includes(t) && !seqTokens.includes(t));
  if (unknown) throw bad(`Unknown token ${unknown}. Use {FY}, {FY2} or {FY4}, and {SEQ} or {SEQ:n}`);
  if (fyTokens.length !== 1) throw bad('Format needs exactly one of {FY}, {FY2}, {FY4}, or numbers would repeat every April');
  if (seqTokens.length !== 1) throw bad('Format needs exactly one {SEQ} or {SEQ:n}');

  const [fyToken] = fyTokens;
  const [seqToken] = seqTokens;
  const literal = format.replace(fyToken, '').replace(seqToken, '');
  if (/[^A-Za-z0-9/-]/.test(literal)) throw bad('Format text may only contain A-Z, a-z, 0-9, "/" and "-"');

  const pad = Number(seqToken.match(/\d+/)?.[0] ?? 1);
  const digits = MAX_LENGTH - literal.length - FY_TOKENS[fyToken]('2026-27').length;
  if (digits < pad) {
    throw bad(`Format makes a ${MAX_LENGTH - digits + pad}-character number, the GST limit is ${MAX_LENGTH}`);
  }

  return {
    /** Highest sequence value that still fits in 16 characters. */
    capacity: 10 ** digits - 1,
    render: (fy, seq) =>
      format.replace(fyToken, FY_TOKENS[fyToken](fy)).replace(seqToken, String(seq).padStart(pad, '0')),
  };
}
