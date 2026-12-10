import { ingestCsv, ingestRows, type IngestOptions, type IngestResult } from "@spark/engine";
import { meterRowsFromXlsx } from "../../import/meter-xlsx";

/** A meter file as the client sends it: the text of a CSV file, or an Excel workbook in base64. */
export interface MeterFileSource {
  csv?: string | undefined;
  xlsx?: string | undefined;
}

/**
 * Reads a meter file of either kind (F-05). A workbook's numbers are real numbers, so their format is known
 * (a decimal point) unless some were typed as text with a comma, or the user chose otherwise.
 */
export function ingestMeterFile(file: MeterFileSource, options: IngestOptions): IngestResult {
  if (file.xlsx !== undefined) {
    const sheet = meterRowsFromXlsx(new Uint8Array(Buffer.from(file.xlsx, "base64")));
    const known = options.decimalFormat !== undefined || sheet.textNumbers;
    return ingestRows(sheet.rows, known ? options : { ...options, decimalFormat: "dot" });
  }
  return ingestCsv(file.csv ?? "", options);
}
