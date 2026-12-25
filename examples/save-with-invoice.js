// The number and the invoice are saved together, or not at all.
// Run: node examples/save-with-invoice.js
import { DatabaseSync } from 'node:sqlite';
import { InvoiceSeq } from '../src/index.js'; // 'invoice-seq' when installed as a package

const db = new DatabaseSync(':memory:'); // your application's own database
db.exec('CREATE TABLE invoices (number TEXT PRIMARY KEY, customer TEXT, paise INTEGER CHECK (paise > 0))');

const seq = new InvoiceSeq(db, { actor: 'billing' });
seq.addSeries('INV', 'INV/{FY}/{SEQ:4}');

function createInvoice(customer, paise) {
  return seq.issue('INV', {}, (doc) => {
    db.prepare('INSERT INTO invoices VALUES (?, ?, ?)').run(doc.number, customer, paise);
  }).number;
}

console.log(createInvoice('Asha Traders', 118000));
try {
  createInvoice('Bad amount', -5); // the insert fails, so its number is released
} catch (error) {
  console.log(`refused: ${error.message}`);
}
console.log(createInvoice('Ravi Stores', 59000)); // follows on, no gap
