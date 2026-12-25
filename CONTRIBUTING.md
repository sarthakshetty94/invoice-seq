# Contributing

Setup is a clone and Node 24 or newer. There is nothing to install.

```sh
npm test
```

## What gets merged quickly

- A bug fix with a test that fails without it.
- Any case where a number is skipped, repeated or lost. Please include the steps.
- Corrections to the GST rules, with a link to the rule, notification or portal page.
- Clearer error messages and docs.
- Anything listed in the open issues.

## What gets closed

- Runtime dependencies.
- Ways to edit, delete or reuse an issued number.
- Network calls or telemetry.
- Making invoices: PDFs, tax calculation, GSTIN lookup, e-invoice upload. This tool only does numbers.
- Other databases. The guarantees rest on SQLite's locking and would need a separate design and test suite.
- Large reformatting or rewrites with no change in behaviour.

## Style

Keep pull requests to one change. Use conventional commit messages (`fix: ...`, `feat: ...`). If you change the output of a command, update the README in the same pull request.
