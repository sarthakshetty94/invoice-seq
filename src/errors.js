/** Every expected failure is one of these; `code` is stable, `message` is for people. */
export class InvoiceSeqError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'InvoiceSeqError';
    this.code = code;
  }
}
