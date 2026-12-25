/**
 * Tables are prefixed so they can live inside an application's own database.
 * The triggers stop accidental edits. Someone who drops them can still change the file,
 * which is what `verify()` is for.
 */
export const SCHEMA = `
CREATE TABLE iseq_series (
  name       TEXT PRIMARY KEY COLLATE NOCASE,
  format     TEXT NOT NULL UNIQUE COLLATE NOCASE,
  start_seq  INTEGER NOT NULL,
  start_fy   TEXT NOT NULL
) STRICT;

CREATE TABLE iseq_documents (
  -- NOCASE: GSTR-1 and the e-invoice portal treat inv/1 and INV/1 as the same number.
  number       TEXT PRIMARY KEY COLLATE NOCASE,
  series       TEXT NOT NULL COLLATE NOCASE REFERENCES iseq_series(name),
  fy           TEXT NOT NULL,
  seq          INTEGER NOT NULL,
  date         TEXT NOT NULL,
  ref          TEXT,
  status       TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'void')),
  issued_at    TEXT NOT NULL,
  voided_at    TEXT,
  void_reason  TEXT,
  UNIQUE (series, fy, seq),
  UNIQUE (series, ref)
) STRICT;

CREATE INDEX iseq_documents_date ON iseq_documents (series, fy, date);

CREATE TABLE iseq_audit (
  id      INTEGER PRIMARY KEY,
  at      TEXT NOT NULL,
  actor   TEXT NOT NULL,
  action  TEXT NOT NULL,
  series  TEXT NOT NULL,
  number  TEXT,
  detail  TEXT NOT NULL,
  hash    TEXT NOT NULL
) STRICT;

CREATE TRIGGER iseq_series_no_update BEFORE UPDATE ON iseq_series
BEGIN SELECT RAISE(ABORT, 'invoice-seq: a series cannot be changed'); END;
CREATE TRIGGER iseq_series_no_delete BEFORE DELETE ON iseq_series
BEGIN SELECT RAISE(ABORT, 'invoice-seq: a series cannot be deleted'); END;

CREATE TRIGGER iseq_documents_only_void BEFORE UPDATE ON iseq_documents
WHEN NOT (OLD.status = 'issued' AND NEW.status = 'void'
  AND NEW.number IS OLD.number AND NEW.series IS OLD.series AND NEW.fy IS OLD.fy
  AND NEW.seq IS OLD.seq AND NEW.date IS OLD.date AND NEW.ref IS OLD.ref
  AND NEW.issued_at IS OLD.issued_at)
BEGIN SELECT RAISE(ABORT, 'invoice-seq: an issued number can only be voided'); END;
CREATE TRIGGER iseq_documents_no_delete BEFORE DELETE ON iseq_documents
BEGIN SELECT RAISE(ABORT, 'invoice-seq: an issued number cannot be deleted, void it'); END;

CREATE TRIGGER iseq_audit_no_update BEFORE UPDATE ON iseq_audit
BEGIN SELECT RAISE(ABORT, 'invoice-seq: the audit log is append-only'); END;
CREATE TRIGGER iseq_audit_no_delete BEFORE DELETE ON iseq_audit
BEGIN SELECT RAISE(ABORT, 'invoice-seq: the audit log is append-only'); END;
`;
