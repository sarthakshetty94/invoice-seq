# Security

Please report vulnerabilities privately through GitHub: **Security > Report a vulnerability** on
https://github.com/vinay-tr/invoice-seq. Do not open a public issue.

Only the latest release gets fixes.

## What counts

- A way to make `verify` report OK after a number was changed or removed, without rebuilding the audit log.
- SQL injection or code execution through any argument.
- Skipped or repeated numbers are ordinary bugs. A public issue is fine for those.

## Known limits

The audit log is tamper-evident, not tamper-proof. Anyone who can write to the database file can replace the
whole file, or rebuild the log with matching hashes. Restrict who can write to the file, keep backups, and record
the `audit head` from `verify` somewhere else.
