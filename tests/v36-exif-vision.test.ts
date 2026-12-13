import { describe, expect, it } from 'vitest';
import { parseExifDateFromBuffer } from '../src/utils/exif';
import { estimateDataUrlBytes } from '../src/utils/image';
import { resolveEntryShopKey } from '../src/utils/shopIndex';
import type { NoodleEntry } from '../src/types/noodle';

/**
 * Helper: build a minimal valid JPEG byte buffer containing an EXIF APP1 header
 * with DateTimeOriginal (0x9003) in either little-endian ('II') or big-endian ('MM') TIFF.
 */
function buildSyntheticExifJpeg(dateStr: string, littleEndian: boolean): ArrayBuffer {
  const strBytes = Array.from(dateStr + '\0', (ch) => ch.charCodeAt(0)); // 20 bytes
  // Layout inside TIFF (starts at offset 12 in JPEG):
  // 0..7: TIFF header (II/MM, 42, IFD0 offset = 8)
  // 8..25: IFD0 (1 entry: tag 0x8769 ExifIFDPointer -> offset 26) + nextIFD=0 (4 bytes) = 2+12+4 = 18 bytes -> ends at 26
  // 26..43: ExifSubIFD (1 entry: tag 0x9003 DateTimeOriginal, type=2 ASCII, count=20, offset=44) + next=0 = 18 bytes -> ends at 44
  // 44..63: ASCII string "YYYY:MM:DD HH:MM:SS\0" (20 bytes)
  const tiffLen = 44 + strBytes.length;
  const app1PayloadLen = 2 + 6 + tiffLen; // segLen includes its own 2 bytes + "Exif\0\0" + tiff
  const totalLen = 2 + 2 + app1PayloadLen + 2; // SOI + APP1 marker + payload + EOI
  const buf = new ArrayBuffer(totalLen);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  // SOI
  view.setUint16(0, 0xffd8, false);
  // APP1 marker + length
  view.setUint16(2, 0xffe1, false);
  view.setUint16(4, app1PayloadLen, false);
  // "Exif\0\0"
  bytes.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 6);

  const tiff = 12;
  // Byte order + magic 42 + IFD0 offset 8
  view.setUint16(tiff + 0, littleEndian ? 0x4949 : 0x4d4d, false);
  view.setUint16(tiff + 2, 42, littleEndian);
  view.setUint32(tiff + 4, 8, littleEndian);

  // IFD0 at tiff+8: 1 entry pointing to ExifSubIFD at 26
  view.setUint16(tiff + 8, 1, littleEndian);
  view.setUint16(tiff + 10, 0x8769, littleEndian); // ExifIFDPointer
  view.setUint16(tiff + 12, 4, littleEndian); // LONG
  view.setUint32(tiff + 14, 1, littleEndian);
  view.setUint32(tiff + 18, 26, littleEndian);
  view.setUint32(tiff + 22, 0, littleEndian);

  // ExifSubIFD at tiff+26: 1 entry for DateTimeOriginal (0x9003)
  view.setUint16(tiff + 26, 1, littleEndian);
  view.setUint16(tiff + 28, 0x9003, littleEndian);
  view.setUint16(tiff + 30, 2, littleEndian); // ASCII
  view.setUint32(tiff + 32, strBytes.length, littleEndian);
  view.setUint32(tiff + 36, 44, littleEndian);
  view.setUint32(tiff + 40, 0, littleEndian);

  // DateTimeOriginal ASCII bytes at tiff+44
  bytes.set(strBytes, tiff + 44);

  // EOI
  view.setUint16(totalLen - 2, 0xffd9, false);
  return buf;
}

describe('v3.6 F4 — Pure EXIF Shooting-Date Parser & Hygiene Rules', () => {
  it('parses EXIF DateTimeOriginal in both Little-Endian (II) and Big-Endian (MM) JPEG headers', () => {
    const leBuf = buildSyntheticExifJpeg('2025:11:18 19:42:05', true);
    expect(parseExifDateFromBuffer(leBuf)).toEqual({
      date: '2025-11-18',
      time: '19:42',
      sourceTag: 'DateTimeOriginal',
    });

    const beBuf = buildSyntheticExifJpeg('2026:02:14 12:08:30', false);
    expect(parseExifDateFromBuffer(beBuf)).toEqual({
      date: '2026-02-14',
      time: '12:08',
      sourceTag: 'DateTimeOriginal',
    });
  });

  it('returns null for non-JPEG (PNG) or EXIF-less images and rejects invalid calendar dates', () => {
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).buffer;
    expect(parseExifDateFromBuffer(pngHeader)).toBeNull();

    const plainJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 0, 0, 0, 0, 0, 0, 0, 0]).buffer;
    expect(parseExifDateFromBuffer(plainJpeg)).toBeNull();

    const invalidDateJpeg = buildSyntheticExifJpeg('2026:02:30 12:00:00', true);
    expect(parseExifDateFromBuffer(invalidDateJpeg)).toBeNull();
  });

  it('estimates base64 dataUrl byte size accurately', () => {
    // 6 bytes -> "aGVsbG8=" (8 base64 chars with 1 '=' padding -> 5 bytes; "MTIzNDU2" -> 6 bytes)
    expect(estimateDataUrlBytes('data:image/jpeg;base64,MTIzNDU2')).toBe(6);
    expect(estimateDataUrlBytes('data:image/jpeg;base64,aGVsbG8=')).toBe(5);
  });

  it('PRD §6.1: treats blank or placeholder shop names as untagged (never creates fake shop branches)', () => {
    const base: NoodleEntry = {
      id: 'e-untagged',
      noodleName: '豚骨拉面',
      shopName: '',
      isHomemade: false,
      category: 'ramen',
      overallScore: 4.5,
      revisit: 'must',
      tags: [],
      eatenAt: '2026-01-15',
      note: '',
      photos: [],
      useFilmFilter: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    expect(resolveEntryShopKey(base)).toBeNull();
    expect(resolveEntryShopKey({ ...base, shopName: '未标记门店' })).toBeNull();
    expect(resolveEntryShopKey({ ...base, shopName: '街头偶遇的面馆' })).toBeNull();
    expect(resolveEntryShopKey({ ...base, shopName: '木桥面馆' })).toBe('manual:::木桥面馆::');
  });
});
