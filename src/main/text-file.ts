import { readFile } from 'fs/promises'

/**
 * A text file's content, whatever it was saved as: UTF-8, UTF-16 with its mark, or the
 * CP949 (EUC-KR) of older Korean Windows programs. Bytes that fit none are shown as "�".
 */
export function decodeText(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data)
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data)
  for (const encoding of ['utf-8', 'euc-kr'])
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(data)
    } catch {
      // Not this one.
    }
  return new TextDecoder().decode(data)
}

export const readText = async (path: string): Promise<string> => decodeText(await readFile(path))
