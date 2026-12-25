import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkNumber } from '../src/index.js';
import { compileFormat } from '../src/format.js';

test('rule 46(b): 16 characters pass, 17 fail, only letters, digits, slash and hyphen', () => {
  assert.equal(checkNumber('INV/2026-27/0001').valid, true); // exactly 16
  assert.equal(checkNumber('INV/2026-27/00001').valid, false); // 17
  assert.equal(checkNumber('').valid, false);
  for (const bad of ['INV 001', 'INV_001', 'INV.001', 'INV#1', 'चालान/1', 'INV\n1']) {
    assert.equal(checkNumber(bad).valid, false, bad);
  }
});

test('a first character the e-invoice portal rejects is a warning, not a rule 46 failure', () => {
  for (const number of ['0001/26-27', '/1', '-1']) {
    const result = checkNumber(number);
    assert.equal(result.valid, true);
    assert.equal(result.warnings.length, 1);
  }
  assert.deepEqual(checkNumber('1/26-27').warnings, []);
});

test('formats render each token', () => {
  assert.equal(compileFormat('INV/{FY}/{SEQ:4}').render('2026-27', 7), 'INV/2026-27/0007');
  assert.equal(compileFormat('R-{FY2}-{SEQ}').render('2026-27', 7), 'R-26-27-7');
  assert.equal(compileFormat('{FY4}/{SEQ:3}').render('2099-00', 12), '9900/012');
});

test('capacity is what fits in 16 characters, and padding may overflow up to it', () => {
  assert.equal(compileFormat('INV/{FY}/{SEQ:4}').capacity, 9999);
  const format = compileFormat('A/{FY4}/{SEQ:3}');
  assert.equal(format.capacity, 999_999_999);
  assert.equal(format.render('2026-27', 1000), 'A/2627/1000');
  assert.equal(format.render('2026-27', format.capacity).length, 16);
});

test('bad formats are refused with a reason', () => {
  const cases = {
    'INV/{FY}/{SEQ:5}': /17-character/,
    'INV/{SEQ:4}': /exactly one of \{FY\}/,
    'INV/{FY}': /exactly one \{SEQ\}/,
    'INV/{FY}/{FY2}/{SEQ}': /exactly one of \{FY\}/,
    'I/{FY2}/{SEQ}{SEQ}': /exactly one \{SEQ\}/,
    'I/{FY2}/{seq}': /Unknown token \{seq\}/,
    'I/{FY2}/{SEQ:0}': /Unknown token/,
    'I_{FY2}/{SEQ}': /may only contain/,
    'I{/{FY2}/{SEQ}': /may only contain/,
  };
  for (const [format, message] of Object.entries(cases)) {
    assert.throws(() => compileFormat(format), { code: 'BAD_FORMAT', message }, format);
  }
});
