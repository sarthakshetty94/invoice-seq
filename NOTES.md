# Notes

## Decisions

- **Node, not PHP.** `php-invoice-number` already covers race-safe fiscal-year numbers for PHP. Node 24 has SQLite built in, so a command-line tool usable from any language needs no dependencies.
- **Plain JavaScript.** Node does not run `.ts` files inside `node_modules`, so TypeScript would need a build step.
- **Node 24 minimum.** It is the only version this was run on. `node:sqlite` is marked "Release candidate" (stability 1.2) in the Node 24 docs.
- **No counter table.** The next number is `MAX(seq) + 1` over documents that cannot be deleted, so there is no second value to drift. The audit log is the independent record.
- **The year token is required.** Rule 46 only asks for uniqueness within a year, but without the year in the number, `void INV/0001` would be ambiguous.
- **`--ref` exists** because the command line cannot share a transaction with the caller. It makes retries safe.
- **SQLite's default journal mode** is kept, so a closed database is a single file.

## Facts checked (25 December 2026)

- Rule 46(b), 16 characters and allowed symbols: wording read on [IndiaFilings](https://www.indiafilings.com/learn/gst-invoice-format-rules) and the [ERPNext docs](https://docs.frappe.io/erpnext/naming-series-as-per-gst-rules), and matched by a search extract of [CBIC's rule 46 page](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule46_v1.00.html). The CBIC page itself could not be opened (certificate error). An older [CBIC page](https://cbic-gst.gov.in/gst-invoice-rules.html), apparently the 2017 draft, has the same clause without the length limit.
- E-invoice document number, `^([a-zA-Z1-9]{1}[a-zA-Z0-9\/-]{0,15})$`: read in the [NIC sandbox schema](https://einv-apisandbox.nic.in/version1.03/generate-irn.html).
- Document numbers ignore case in GSTR-1 and, from 1 June 2025, on the e-invoice portal: GSTN advisory of 4 April 2025, via search extracts of [TaxGuru](https://taxguru.in/goods-and-service-tax/gst-advisory-case-sensitivity-irn-generation.html) and others.
- GSTR-1 table 13 columns (from, to, total, cancelled, net issued): search extracts of the [form](https://statetax.goa.gov.in/PDF/gst_forms/Return.pdf) and [Oracle's description](https://docs.oracle.com/en/applications/jd-edwards/localizations/9.2/eoaid/gstr1-information-extract-section-13.html).

## Prior art

Searched GitHub, npm, Packagist, PyPI and the web on 25 December 2026.

| Project | Stars | Last push | What it lacks here |
|---|---|---|---|
| [django-sequences](https://github.com/aaugustin/django-sequences) | 245 | 2026-10-02 | Django only. No formatting, FY reset, GST check, voids or audit log |
| [laravel-auto-sequence](https://github.com/madebyclowd/laravel-auto-sequence) | 16 | 2026-08-23 | Laravel only. README mentions no GST check or voids |
| [laravel-sequence](https://github.com/tenthfeet/laravel-sequence) | 3 | 2026-07-01 | Laravel only, has an April FY. README mentions no GST check, voids or audit log |
| [php-invoice-number](https://github.com/asimcreative/php-invoice-number) | 0 | 2026-12-21 | **Closest on numbering**: PHP, SQLite, FY start month, race test. README mentions no GST check, voids or audit log |
| [gst-invoice-helper](https://github.com/SamruddhBorker/gst-invoice-helper) | 0 | 2026-11-18 | **Closest on GST**: Python and SQLite, April FY, 16 characters, cancellation. A whole invoice app, no audit log |
| [pg-gapless](https://github.com/mnevfel/pg-gapless) | 0 | 2026-11-28 | PostgreSQL. README mentions no FY reset or voids |
| [sequent](https://github.com/zkrebbekx/sequent) | 0 | 2026-12-21 | Go. You write the storage |
| [laravel-document-numbering](https://github.com/vimatech-io/laravel-document-numbering) | 0 | 2026-12-17 | Laravel only |
| [@zenuinebit/invoice-number](https://www.npmjs.com/package/@zenuinebit/invoice-number) | n/a | 2026-10-12 | FY and GST check, but stores nothing: concurrency is left to you |

**Gate result: continue.** The only project above 100 stars is a bare counter for one framework. The active ones that overlap are new, have 0 stars, and none has the whole set. This is a judgement call: each separate feature exists somewhere, and the combination is what is new.

## Later

- The items in ISSUES.md.
- Moving a book between machines or merging two books.
- `verify` loads the whole book into memory. Stream it if someone has a book large enough to matter.

## Decisions for Vinay

1. **Is the overlap acceptable?** The gate wording ("active and clearly covering the same core") could be read more strictly because of `php-invoice-number` and `gst-invoice-helper`. Default: build, and name both in the README.
2. **npm publishing.** Not done. The README installs from a clone. The npm registry had no package called `invoice-seq` on 25 December 2026.
3. **The 16-character limit has no off switch.** Default: always on, as the tool is for GST.
4. **Backdating within a year** is refused unless `--allow-backdate` is given. Rule 46 does not mention date order. This is a cautious default.
5. **Security reports** go through GitHub's private reporting, which `publish.sh` turns on, so no email address is published.
