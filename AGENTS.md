# Notes for coding agents

- Test: `npm test`. Needs Node 24+, no install, no network.
- Plain JavaScript (ESM). Do not add dependencies or a build step.

## Layout

- `src/index.js`: the `InvoiceSeq` class. All writes go through `#write`.
- `src/format.js`: rule 46(b) and format tokens. `src/dates.js`: Indian dates and financial years.
- `src/schema.js`: tables and triggers. `src/verify.js`: audit hashes and replay.
- `bin/invoice-seq.js`: argument parsing and printing only.

## Must stay true

- The last number is read after `BEGIN IMMEDIATE`, never before. `test/race.test.js` fails otherwise.
- A number, its audit row and the caller's `save()` commit together or not at all.
- Issued numbers are never updated (except to void), deleted or reused.
- Every write adds an audit row that `findProblems` can replay. A new action needs a branch there.
- Changing `auditHash` or the tables breaks existing files. Do not do it without a migration.
- `next` prints only the number on stdout. Notes go to stderr.
