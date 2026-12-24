/** A finished PDF ends with `%%EOF`; readers accept it anywhere in the last 1024 bytes. */
export function isCompletePdf(data: Buffer): boolean {
  return data.subarray(-1024).includes('%%EOF')
}

/** Passwords that opened a PDF, by path, so it is asked for once. In memory only. */
export const pdfPasswords = new Map<string, string>()

/** The page names of PDFs opened in this run, by path; none for a PDF that only counts. */
export const pdfPageLabels = new Map<string, string[]>()
