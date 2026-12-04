// pdf-parse ships no bundled TypeScript types. This is a minimal shim
// covering only the bit we use (default export is a function that takes a
// Buffer and resolves with the parsed document, most importantly `.text`).
declare module "pdf-parse" {
  interface PdfParseResult {
    text: string;
    numpages: number;
    numrender: number;
    info: Record<string, unknown>;
    metadata: unknown;
    version: string;
  }

  function pdfParse(dataBuffer: Buffer, options?: Record<string, unknown>): Promise<PdfParseResult>;

  export = pdfParse;
}
