import zlib from 'node:zlib';

/**
 * A minimal, defensive ZIP reader for one purpose: pulling `word/document.xml` out of a .docx. Nothing is ever
 * written to disk and no path is ever used, so path traversal does not exist here. Limits: entry count, declared and
 * actual output size (a "zip bomb" cannot inflate beyond the cap), no encryption, no ZIP64.
 */
export class ZipError extends Error {
  code: 'not_zip' | 'unsupported' | 'encrypted' | 'too_big' | 'corrupt' | 'missing';
  constructor(code: ZipError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  offset: number;
  flags: number;
}

const MAX_ENTRIES = 5000;

export function listEntries(buf: Buffer): ZipEntry[] {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw new ZipError('not_zip', 'Это не ZIP-файл.');
  // end of central directory: search backwards (the comment may be up to 64 KiB)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('corrupt', 'Повреждённый архив.');
  const total = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new ZipError('unsupported', 'ZIP64 не поддерживается.');
  if (total > MAX_ENTRIES) throw new ZipError('too_big', 'В архиве слишком много файлов.');
  if (cdOffset + cdSize > buf.length) throw new ZipError('corrupt', 'Повреждённый архив.');
  const entries: ZipEntry[] = [];
  let p = cdOffset;
  for (let n = 0; n < total; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new ZipError('corrupt', 'Повреждённый архив.');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    if (p + 46 + nameLen > buf.length) throw new ZipError('corrupt', 'Повреждённый архив.');
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    entries.push({ name, method, compressedSize, size, offset, flags });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export function readEntry(buf: Buffer, e: ZipEntry, maxOutput: number): Buffer {
  if (e.flags & 1) throw new ZipError('encrypted', 'Файл защищён паролем.');
  if (e.size > maxOutput) throw new ZipError('too_big', 'Файл внутри архива слишком большой.');
  if (e.offset + 30 > buf.length || buf.readUInt32LE(e.offset) !== 0x04034b50) throw new ZipError('corrupt', 'Повреждённый архив.');
  const nameLen = buf.readUInt16LE(e.offset + 26);
  const extraLen = buf.readUInt16LE(e.offset + 28);
  const start = e.offset + 30 + nameLen + extraLen;
  const end = start + e.compressedSize;
  if (end > buf.length) throw new ZipError('corrupt', 'Повреждённый архив.');
  const raw = buf.subarray(start, end);
  try {
    if (e.method === 0) return raw.length > maxOutput ? (() => { throw new ZipError('too_big', 'Файл внутри архива слишком большой.'); })() : raw;
    if (e.method === 8) return zlib.inflateRawSync(raw, { maxOutputLength: maxOutput });
  } catch (err) {
    if (err instanceof ZipError) throw err;
    if ((err as any)?.code === 'ERR_BUFFER_TOO_LARGE' || err instanceof RangeError) throw new ZipError('too_big', 'Файл внутри архива слишком большой.');
    throw new ZipError('corrupt', 'Повреждённый архив.');
  }
  throw new ZipError('unsupported', 'Способ сжатия не поддерживается.');
}
