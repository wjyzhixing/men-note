/**
 * Zero-dependency client-side JPEG EXIF shooting timestamp reader (PRD v3.6 §6.2).
 *
 * Strictly reads ONLY embedded EXIF DateTimeOriginal (0x9003), DateTimeDigitized (0x9004),
 * or Image DateTime (0x0132) from the raw file bytes BEFORE canvas compression.
 *
 * NEVER falls back to File.lastModified (per PRD §6.2: "文件修改时间不作拍摄时间").
 */

export interface ExifPhotoDate {
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  sourceTag: 'DateTimeOriginal' | 'DateTimeDigitized' | 'DateTime';
}

function parseExifDateString(raw: string): { date: string; time?: string } | null {
  const m = raw.trim().match(/^(\d{4})[:\-](\d{2})[:\-](\d{2})(?:\s+(\d{2}):(\d{2})(?::\d{2})?)?/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  // Reject impossible calendar dates (e.g., Feb 30)
  const probe = new Date(year, month - 1, day);
  if (probe.getFullYear() !== year || probe.getMonth() !== month - 1 || probe.getDate() !== day) {
    return null;
  }
  const date = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (m[4] !== undefined && m[5] !== undefined) {
    const hh = Number(m[4]);
    const mm = Number(m[5]);
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return { date, time: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}` };
    }
  }
  return { date };
}

function readAscii(view: DataView, start: number, len: number): string {
  const max = Math.min(view.byteLength, start + len);
  let out = '';
  for (let i = start; i < max; i += 1) {
    const code = view.getUint8(i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function readIfdStringTag(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean,
  targetTags: number[]
): { tag: number; value: string } | null {
  const base = tiffStart + ifdOffset;
  if (base < 0 || base + 2 > view.byteLength) return null;
  const entryCount = view.getUint16(base, littleEndian);
  const found = new Map<number, string>();

  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = base + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;
    const tag = view.getUint16(entryOffset, littleEndian);
    if (!targetTags.includes(tag)) continue;
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);
    if (type !== 2 || count < 10 || count > 64) continue; // ASCII string
    const valOffset =
      count <= 4
        ? entryOffset + 8
        : tiffStart + view.getUint32(entryOffset + 8, littleEndian);
    if (valOffset < 0 || valOffset + count > view.byteLength) continue;
    found.set(tag, readAscii(view, valOffset, count));
  }

  for (const tag of targetTags) {
    const value = found.get(tag);
    if (value) return { tag, value };
  }
  return null;
}

function findExifSubIfdOffset(
  view: DataView,
  tiffStart: number,
  ifd0Offset: number,
  littleEndian: boolean
): number | null {
  const base = tiffStart + ifd0Offset;
  if (base < 0 || base + 2 > view.byteLength) return null;
  const entryCount = view.getUint16(base, littleEndian);
  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = base + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;
    const tag = view.getUint16(entryOffset, littleEndian);
    if (tag === 0x8769) {
      // ExifIFDPointer
      return view.getUint32(entryOffset + 8, littleEndian);
    }
  }
  return null;
}

export function parseExifDateFromBuffer(buffer: ArrayBuffer): ExifPhotoDate | null {
  if (!buffer || buffer.byteLength < 12) return null;
  const view = new DataView(buffer);

  // Must start with JPEG SOI marker 0xFFD8
  if (view.getUint16(0, false) !== 0xffd8) return null;

  let offset = 2;
  const limit = Math.min(view.byteLength, 256 * 1024); // EXIF APP1 is always near start
  while (offset + 4 <= limit) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);
    // Start of Scan (0xDA) or End of Image (0xD9) -> stop scanning headers
    if (marker === 0xda || marker === 0xd9) break;
    // Standalone markers without length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      offset += 2;
      continue;
    }

    const segLen = view.getUint16(offset + 2, false);
    if (segLen < 2 || offset + 2 + segLen > view.byteLength) break;

    // APP1 (0xE1) with "Exif\0\0"
    if (marker === 0xe1 && segLen >= 16) {
      const exifHeader = readAscii(view, offset + 4, 6);
      if (exifHeader === 'Exif') {
        const tiffStart = offset + 10;
        if (tiffStart + 8 <= view.byteLength) {
          const byteOrder = view.getUint16(tiffStart, false);
          const littleEndian = byteOrder === 0x4949;
          const bigEndian = byteOrder === 0x4d4d;
          if (littleEndian || bigEndian) {
            const magic = view.getUint16(tiffStart + 2, littleEndian);
            if (magic === 42) {
              const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian);

              // Priority 1: Exif SubIFD DateTimeOriginal (0x9003) -> DateTimeDigitized (0x9004)
              const exifSubOffset = findExifSubIfdOffset(view, tiffStart, ifd0Offset, littleEndian);
              if (exifSubOffset !== null) {
                const subHit = readIfdStringTag(view, tiffStart, exifSubOffset, littleEndian, [
                  0x9003,
                  0x9004,
                ]);
                if (subHit) {
                  const parsed = parseExifDateString(subHit.value);
                  if (parsed) {
                    return {
                      ...parsed,
                      sourceTag: subHit.tag === 0x9003 ? 'DateTimeOriginal' : 'DateTimeDigitized',
                    };
                  }
                }
              }

              // Priority 2: IFD0 DateTime (0x0132)
              const ifd0Hit = readIfdStringTag(view, tiffStart, ifd0Offset, littleEndian, [0x0132]);
              if (ifd0Hit) {
                const parsed = parseExifDateString(ifd0Hit.value);
                if (parsed) {
                  return { ...parsed, sourceTag: 'DateTime' };
                }
              }
            }
          }
        }
      }
    }

    offset += 2 + segLen;
  }

  return null;
}

export async function readPhotoExifDate(file: File): Promise<ExifPhotoDate | null> {
  try {
    // Only JPEG files contain EXIF APP1 headers in our parser; never use file.lastModified!
    if (file.type && !/jpeg|jpg/i.test(file.type)) {
      return null;
    }
    const slice = file.slice(0, 256 * 1024);
    const buffer = await slice.arrayBuffer();
    return parseExifDateFromBuffer(buffer);
  } catch {
    return null;
  }
}
