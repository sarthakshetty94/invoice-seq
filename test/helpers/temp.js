import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A database path in a temporary folder that is removed when the test ends. */
export function tempDb(t) {
  const dir = mkdtempSync(join(tmpdir(), 'invoice-seq-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'book.db');
}
