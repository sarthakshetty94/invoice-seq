// Child process for the race test: node issue-many.js DB COUNT
// Every fourth attempt fails inside save(), the way a real invoice insert would.
import { InvoiceSeq } from '../../src/index.js';

const [, , file, count] = process.argv;
const seq = new InvoiceSeq(file, { actor: `pid-${process.pid}` });
const numbers = [];
const pause = new Int32Array(new SharedArrayBuffer(4));
for (let attempt = 1; numbers.length < Number(count); attempt += 1) {
  // SQLite's lock is not fair: without a pause one process can finish before the next gets a turn.
  Atomics.wait(pause, 0, 0, 2);
  try {
    const doc = seq.issue('INV', {}, () => {
      if (attempt % 4 === 0) throw new Error('simulated failed insert');
    });
    numbers.push(doc.number);
  } catch (error) {
    if (error.message !== 'simulated failed insert') throw error;
  }
}
seq.close();
console.log(JSON.stringify(numbers));
