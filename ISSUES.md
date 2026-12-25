# Day-one issues

`publish.sh` creates one GitHub issue from each section below. The `Labels:` line is optional.

## 1. Add `--csv` to `list` and `report`

Labels: enhancement, good first issue

Accountants want to open the output in a spreadsheet. `--json` exists, CSV does not.

**Do:** add a `--csv` flag to `list` and `report` in `bin/invoice-seq.js`, using the same columns as the table. Quote values that contain commas, quotes or newlines. Put an apostrophe before `ref` and void-reason values that start with `=`, `+`, `-` or `@`, so a spreadsheet does not run them as formulas.

**Done when:** a test in `test/cli.test.js` covers a void reason containing a comma and a quote, and one starting with `=`.

## 2. Let `verify` check a saved audit head

Labels: enhancement, good first issue

The README suggests noting the `audit head` elsewhere, but checking it later means searching `audit --json` by hand.

**Do:** add `verify --head HASH`. It fails if no row in the audit log has that hash. Add the same option to `InvoiceSeq.verify()`.

**Done when:** tests cover a head from an earlier `verify` (passes after more numbers are issued) and an unknown head (exit code 1).

## 3. Warn when a series is nearly full

Labels: enhancement, good first issue

`INV/{FY}/{SEQ:4}` has room for 9999 numbers a year. Today the first sign of trouble is a refusal at 10000.

**Do:** when `next` issues a number above 90% of the series capacity, print one line to stderr with the count left. Stdout must still contain only the number.

**Done when:** a CLI test uses `series add --start` to get near the limit and checks both streams.

## 4. Add a `backup` command

Labels: enhancement

Copying a SQLite file while it is being written can produce a broken copy. Node has a safe `backup()` function in `node:sqlite`.

**Do:** add `invoice-seq backup FILE`. Refuse to overwrite an existing file. Run `verify` on the copy and report the result.

**Done when:** tests cover a good backup, and a refusal when the target exists.

## 5. Run the tests on Windows and macOS in CI

Labels: enhancement, help wanted

The tests have only been run on Linux. File locking differs between systems, and it is what this tool depends on.

**Do:** add `windows-latest` and `macos-latest` to `.github/workflows/ci.yml` as a matrix, and fix what breaks. The kill test is already skipped on Windows.

**Done when:** all three pass, and NOTES.md says which systems are tested.

## 6. Add an example that calls the command line from PHP or Python

Labels: documentation, good first issue

The README says any language can use the command line, but the only full example is in Node.

**Do:** add one short file in `examples/` that runs `next --ref`, saves the invoice, and voids the number if the invoice is abandoned. Pass arguments as a list, not through a shell string.

**Done when:** the example runs on a fresh database, and the README links to it.

## 7. Add TypeScript declarations

Labels: enhancement, good first issue

The code has partial JSDoc but no `.d.ts`, so TypeScript users get no types.

**Do:** hand-write `src/index.d.ts` for everything exported from `src/index.js`, including the document and error types. Add it to `package.json` under `exports`. No build step and no new dependencies.

**Done when:** a small `.ts` file that uses `issue`, `void` and `report` passes `tsc --noEmit --strict`. Say in the pull request which TypeScript version you used.
