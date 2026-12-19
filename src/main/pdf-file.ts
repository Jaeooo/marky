/** A finished PDF ends with `%%EOF`; readers accept it anywhere in the last 1024 bytes. */
export function isCompletePdf(data: Buffer): boolean {
  return data.subarray(-1024).includes('%%EOF')
}
