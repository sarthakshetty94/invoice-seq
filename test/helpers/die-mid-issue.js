// Child process for the crash test: takes a number, then is killed before the commit.
import { InvoiceSeq } from '../../src/index.js';

new InvoiceSeq(process.argv[2]).issue('INV', {}, (doc) => {
  process.stdout.write(doc.number);
  process.kill(process.pid, 'SIGKILL');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10_000);
});
