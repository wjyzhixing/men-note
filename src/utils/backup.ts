import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  getActiveSpaceId,
  saveBackupStagingBatch,
  saveDraft,
  saveEntry,
  saveWish,
} from '../db/database';
import type { BackupStagingBatch, NoodleEntry, WishItem } from '../types/noodle';
import { fetchAuthorizedPhotoBlob } from './authMedia';

export interface MenNoteBackupPayload {
  app: 'men-note';
  version: 1;
  exportedAt: string;
  entries: NoodleEntry[];
  wishes: WishItem[];
}

export interface MenNoteZipManifest {
  app: 'men-note';
  formatVersion: 2;
  appVersion: '3.4';
  exportedAt: string;
  complete: boolean;
  entryCount: number;
  trashedEntryCount: number;
  wishCount: number;
  trashedWishCount: number;
  mediaCount: number;
  missingMediaRefs: string[];
  hasDraft: boolean;
  checksums: Record<string, string>;
}

export interface MenNoteZipData {
  entries: NoodleEntry[];
  wishes: WishItem[];
  draft?: Partial<NoodleEntry> | null;
}

export interface ZipBackupBuildResult {
  blob: Blob;
  filename: string;
  manifest: MenNoteZipManifest;
  missingMedia: Array<{ entryId: string; noodleName: string; url: string }>;
}

export interface ParsedBackupBundle {
  format: 'zip-v2' | 'json-v1';
  exportedAt: string;
  complete: boolean;
  entries: NoodleEntry[];
  wishes: WishItem[];
  draft?: Partial<NoodleEntry> | null;
  missingMediaCount: number;
}

export interface BackupDryRunAnalysis {
  bundle: ParsedBackupBundle;
  addedEntries: NoodleEntry[];
  unchangedEntries: NoodleEntry[];
  conflictingEntries: Array<{ incoming: NoodleEntry; existing: NoodleEntry }>;
  addedWishes: WishItem[];
  unchangedWishes: WishItem[];
  conflictingWishes: Array<{ incoming: WishItem; existing: WishItem }>;
  trashedCount: number;
  missingMediaCount: number;
}

const MAX_ZIP_BYTES = 80 * 1024 * 1024;
const MAX_ZIP_FILES = 2000;
const MAX_UNCOMPRESSED_BYTES = 120 * 1024 * 1024;

export async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const hashBuf = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function mimeToExt(mime: string): string {
  const m = (mime || '').toLowerCase();
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  if (m.includes('gif')) return 'gif';
  return 'jpg';
}

function extToMime(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; contentType: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  const contentType = match[1].toLowerCase();
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, contentType };
}

function sanitizeEntryForBackup(e: NoodleEntry): NoodleEntry {
  return {
    id: e.id,
    noodleName: e.noodleName,
    shopName: e.shopName,
    isHomemade: Boolean(e.isHomemade),
    category: e.category,
    overallScore: e.overallScore,
    subScores: e.subScores,
    revisit: e.revisit,
    stamp: e.stamp,
    tags: Array.isArray(e.tags) ? e.tags : [],
    price: e.price,
    eatenAt: e.eatenAt,
    weather: e.weather,
    companion: e.companion,
    note: e.note || '',
    photos: Array.isArray(e.photos) ? [...e.photos] : [],
    useFilmFilter: Boolean(e.useFilmFilter),
    poiId: e.poiId,
    shopAddress: e.shopAddress,
    shopLat: e.shopLat,
    shopLng: e.shopLng,
    shopCity: e.shopCity,
    eatenTime: e.eatenTime,
    portionSize: e.portionSize,
    noodleOrigin: e.noodleOrigin,
    noodleStyle: e.noodleStyle,
    coverArt: e.coverArt,
    coverArtSource: e.coverArtSource,
    coverMode: e.coverMode,
    isPublicReview: false, // R1/R6: Backups always stay private upon restore
    trashedAt: e.trashedAt ?? null,
    purgeAfter: e.purgeAfter ?? null,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

function sanitizeWishForBackup(w: WishItem): WishItem {
  return {
    id: w.id,
    shopName: w.shopName,
    recommendedNoodle: w.recommendedNoodle,
    area: w.area,
    source: w.source,
    memo: w.memo,
    poiId: w.poiId,
    address: w.address,
    tel: w.tel,
    lat: w.lat,
    lng: w.lng,
    visited: Boolean(w.visited),
    linkedEntryId: w.linkedEntryId,
    trashedAt: w.trashedAt ?? null,
    purgeAfter: w.purgeAfter ?? null,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * R6: Full portable offline ZIP backup with SHA-256 deduplicated media & integrity manifest.
 * Strictly excludes isSample records and never includes auth tokens or public snapshots.
 */
export async function buildFullZipBackup(options: {
  entries: NoodleEntry[];
  wishes: WishItem[];
  draft?: Partial<NoodleEntry> | null;
  includeDraft?: boolean;
  includeTrashed?: boolean;
  token?: string | null;
  onProgress?: (msg: string) => void;
}): Promise<ZipBackupBuildResult> {
  const realEntries = options.entries
    .filter((e) => !e.isSample && !e.deletedAt && (options.includeTrashed !== false || !e.trashedAt))
    .map(sanitizeEntryForBackup);
  const realWishes = options.wishes
    .filter((w) => !w.isSample && !w.deletedAt && (options.includeTrashed !== false || !w.trashedAt))
    .map(sanitizeWishForBackup);

  const files: Record<string, Uint8Array> = {};
  const checksums: Record<string, string> = {};
  const mediaHashToPath = new Map<string, string>();
  const missingMedia: Array<{ entryId: string; noodleName: string; url: string }> = [];
  const missingMediaRefs: string[] = [];

  let processedPhotos = 0;
  for (const entry of realEntries) {
    const nextPhotos: string[] = [];
    for (const photo of entry.photos) {
      processedPhotos += 1;
      options.onProgress?.(`正在打包第 ${processedPhotos} 张手账照片…`);
      let bytes: Uint8Array | null = null;
      let contentType = 'image/jpeg';

      if (photo.startsWith('data:image/')) {
        const parsed = dataUrlToBytes(photo);
        if (parsed) {
          bytes = parsed.bytes;
          contentType = parsed.contentType;
        }
      } else {
        const fetched = await fetchAuthorizedPhotoBlob(photo, options.token);
        if (fetched) {
          bytes = new Uint8Array(await fetched.blob.arrayBuffer());
          contentType = fetched.contentType;
        }
      }

      if (!bytes || bytes.byteLength === 0) {
        missingMedia.push({ entryId: entry.id, noodleName: entry.noodleName, url: photo });
        missingMediaRefs.push(`${entry.id}::${photo}`);
        // Preserve original marker so restore knows a photo was missing
        nextPhotos.push(`missing::${photo}`);
        continue;
      }

      const hash = await sha256HexBytes(bytes);
      let mediaPath = mediaHashToPath.get(hash);
      if (!mediaPath) {
        const ext = mimeToExt(contentType);
        mediaPath = `media/${hash}.${ext}`;
        mediaHashToPath.set(hash, mediaPath);
        files[mediaPath] = bytes;
        checksums[mediaPath] = hash;
      }
      nextPhotos.push(mediaPath);
    }
    entry.photos = nextPhotos;

    // v4.1 F9: Also pack private illustrated cover into deduplicated ZIP media
    if (entry.coverArt && !entry.coverArt.startsWith('missing::')) {
      processedPhotos += 1;
      options.onProgress?.(`正在打包第 ${processedPhotos} 张插画封面…`);
      let cBytes: Uint8Array | null = null;
      let cType = 'image/png';
      if (entry.coverArt.startsWith('data:image/')) {
        const parsed = dataUrlToBytes(entry.coverArt);
        if (parsed) {
          cBytes = parsed.bytes;
          cType = parsed.contentType;
        }
      } else {
        const fetched = await fetchAuthorizedPhotoBlob(entry.coverArt, options.token);
        if (fetched) {
          cBytes = new Uint8Array(await fetched.blob.arrayBuffer());
          cType = fetched.contentType;
        }
      }
      if (!cBytes || cBytes.byteLength === 0) {
        missingMedia.push({ entryId: entry.id, noodleName: `${entry.noodleName}（插画封面）`, url: entry.coverArt });
        missingMediaRefs.push(`${entry.id}::coverArt::${entry.coverArt}`);
        entry.coverArt = `missing::${entry.coverArt}`;
      } else {
        const hash = await sha256HexBytes(cBytes);
        let mediaPath = mediaHashToPath.get(hash);
        if (!mediaPath) {
          const ext = mimeToExt(cType);
          mediaPath = `media/${hash}.${ext}`;
          mediaHashToPath.set(hash, mediaPath);
          files[mediaPath] = cBytes;
          checksums[mediaPath] = hash;
        }
        entry.coverArt = mediaPath;
      }
    }
  }

  const dataPayload: MenNoteZipData = {
    entries: realEntries,
    wishes: realWishes,
    draft: options.includeDraft && options.draft ? options.draft : null,
  };
  const dataBytes = strToU8(JSON.stringify(dataPayload, null, 2));
  files['data.json'] = dataBytes;
  checksums['data.json'] = await sha256HexBytes(dataBytes);

  const exportedAt = new Date().toISOString();
  const complete = missingMedia.length === 0;
  const manifest: MenNoteZipManifest = {
    app: 'men-note',
    formatVersion: 2,
    appVersion: '3.4',
    exportedAt,
    complete,
    entryCount: realEntries.filter((e) => !e.trashedAt).length,
    trashedEntryCount: realEntries.filter((e) => Boolean(e.trashedAt)).length,
    wishCount: realWishes.filter((w) => !w.trashedAt).length,
    trashedWishCount: realWishes.filter((w) => Boolean(w.trashedAt)).length,
    mediaCount: mediaHashToPath.size,
    missingMediaRefs,
    hasDraft: Boolean(dataPayload.draft),
    checksums,
  };
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));

  options.onProgress?.('正在生成离线归档 ZIP…');
  // Images are already JPEG/WebP compressed, so level 0 on media & level 6 on json is super fast!
  const zippedEntries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  for (const [k, v] of Object.entries(files)) {
    zippedEntries[k] = [v, { level: k.startsWith('media/') ? 0 : 6 }];
  }
  const zipped = zipSync(zippedEntries);
  const blobCopy = new Uint8Array(zipped.byteLength);
  blobCopy.set(zipped);
  const blob = new Blob([blobCopy.buffer], { type: 'application/zip' });

  const dateStr = exportedAt.slice(0, 10);
  const filename = complete
    ? `men-note-backup-${dateStr}.zip`
    : `men-note-backup-${dateStr}-incomplete.zip`;

  return { blob, filename, manifest, missingMedia };
}

/**
 * Legacy lightweight JSON export (text metadata only; excludes samples).
 */
export function exportBackupToFile(entries: NoodleEntry[], wishes: WishItem[]): void {
  const realEntries = entries.filter((e) => !e.isSample && !e.deletedAt).map(sanitizeEntryForBackup);
  const realWishes = wishes.filter((w) => !w.isSample && !w.deletedAt).map(sanitizeWishForBackup);

  const payload: MenNoteBackupPayload = {
    app: 'men-note',
    version: 1,
    exportedAt: new Date().toISOString(),
    entries: realEntries,
    wishes: realWishes,
  };

  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const dateStr = new Date().toISOString().slice(0, 10);
  triggerBlobDownload(blob, `men-note-light-${dateStr}.json`);
}

function validateEntriesArray(raw: unknown): NoodleEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (e): e is NoodleEntry =>
        typeof e === 'object' &&
        e !== null &&
        typeof (e as NoodleEntry).id === 'string' &&
        typeof (e as NoodleEntry).noodleName === 'string' &&
        typeof (e as NoodleEntry).overallScore === 'number' &&
        !(e as NoodleEntry).isSample
    )
    .map((e) => ({
      ...e,
      isSample: false,
      isPublicReview: false,
      tags: Array.isArray(e.tags) ? e.tags : [],
      photos: Array.isArray(e.photos) ? e.photos : [],
    }));
}

function validateWishesArray(raw: unknown): WishItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (w): w is WishItem =>
        typeof w === 'object' &&
        w !== null &&
        typeof (w as WishItem).id === 'string' &&
        typeof (w as WishItem).shopName === 'string' &&
        !(w as WishItem).isSample
    )
    .map((w) => ({
      ...w,
      isSample: false,
    }));
}

/**
 * Parse and integrity-check either a v3.4 ZIP backup or a legacy v1 JSON backup.
 * Does NOT write anything to IndexedDB.
 */
export async function parseZipBackupBytes(rawBytes: Uint8Array): Promise<ParsedBackupBundle> {
  if (rawBytes.byteLength > MAX_ZIP_BYTES) {
    throw new Error('备份包超过 80MB 上限，请确认文件是否正确');
  }

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(rawBytes);
  } catch {
    throw new Error('ZIP 文件已损坏或格式无效，无法解析');
  }

  const fileNames = Object.keys(unzipped);
  if (fileNames.length > MAX_ZIP_FILES) {
    throw new Error('备份包内文件数量异常，已中止导入');
  }

  let totalBytes = 0;
  for (const name of fileNames) {
    if (name.includes('..') || name.startsWith('/') || name.includes('\\')) {
      throw new Error('备份包包含不安全的文件路径，已拒绝导入');
    }
    totalBytes += unzipped[name].byteLength;
    if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('备份包解压体积过大，已中止导入');
    }
  }

  const manifestBytes = unzipped['manifest.json'];
  const dataBytes = unzipped['data.json'];
  if (!manifestBytes || !dataBytes) {
    throw new Error('备份包缺少 manifest.json 或 data.json，不是有效的吃面手账完整备份');
  }

  let manifest: Partial<MenNoteZipManifest>;
  try {
    manifest = JSON.parse(strFromU8(manifestBytes)) as Partial<MenNoteZipManifest>;
  } catch {
    throw new Error('备份包 manifest.json 解析失败');
  }

  if (manifest.app !== 'men-note' || manifest.formatVersion !== 2) {
    throw new Error('这个 ZIP 不是受支持的《吃面手账》v2 备份包');
  }

  // Verify SHA-256 checksums for data.json and all listed media files (AC11 tamper check)
  if (manifest.checksums && typeof manifest.checksums === 'object') {
    const expectedDataHash = manifest.checksums['data.json'];
    if (expectedDataHash) {
      const actualDataHash = await sha256HexBytes(dataBytes);
      if (actualDataHash !== expectedDataHash) {
        throw new Error('备份包 data.json 校验失败（文件可能已损坏或被篡改）');
      }
    }
    for (const [filePath, expectedHash] of Object.entries(manifest.checksums)) {
      if (filePath === 'data.json') continue;
      const content = unzipped[filePath];
      if (!content) {
        throw new Error(`备份包缺少校验清单中的照片文件：${filePath}`);
      }
      const actualHash = await sha256HexBytes(content);
      if (actualHash !== expectedHash) {
        throw new Error(`备份包照片 ${filePath} 校验和不一致，文件可能已损坏`);
      }
    }
  }

  let parsedData: Partial<MenNoteZipData>;
  try {
    parsedData = JSON.parse(strFromU8(dataBytes)) as Partial<MenNoteZipData>;
  } catch {
    throw new Error('备份包 data.json 格式损坏');
  }

  const entries = validateEntriesArray(parsedData.entries);
  const wishes = validateWishesArray(parsedData.wishes);

  // Restore inline media data URLs from media/* files
  let missingMediaCount = 0;
  for (const entry of entries) {
    const restoredPhotos: string[] = [];
    for (const ref of entry.photos) {
      if (ref.startsWith('media/')) {
        const mediaBytes = unzipped[ref];
        if (mediaBytes && mediaBytes.byteLength > 0) {
          const mime = extToMime(ref);
          restoredPhotos.push(`data:${mime};base64,${bytesToBase64(mediaBytes)}`);
        } else {
          missingMediaCount += 1;
        }
      } else if (ref.startsWith('missing::')) {
        missingMediaCount += 1;
      } else if (ref.startsWith('data:image/')) {
        restoredPhotos.push(ref);
      } else if (ref.startsWith('/api/uploads/')) {
        restoredPhotos.push(ref);
      }
    }
    entry.photos = restoredPhotos;

    // v4.1 F9: Restore private illustrated cover from media/* if bundled
    if (entry.coverArt) {
      if (entry.coverArt.startsWith('media/')) {
        const mediaBytes = unzipped[entry.coverArt];
        if (mediaBytes && mediaBytes.byteLength > 0) {
          const mime = extToMime(entry.coverArt);
          entry.coverArt = `data:${mime};base64,${bytesToBase64(mediaBytes)}`;
        } else {
          missingMediaCount += 1;
          entry.coverArt = undefined;
          entry.coverMode = 'photo';
        }
      } else if (entry.coverArt.startsWith('missing::')) {
        missingMediaCount += 1;
        entry.coverArt = undefined;
        entry.coverMode = 'photo';
      }
    }
  }

  return {
    format: 'zip-v2',
    exportedAt: manifest.exportedAt || new Date().toISOString(),
    complete: manifest.complete !== false && missingMediaCount === 0,
    entries,
    wishes,
    draft: parsedData.draft ?? null,
    missingMediaCount,
  };
}

export async function parseBackupFile(file: File): Promise<ParsedBackupBundle> {
  const name = file.name.toLowerCase();
  const buf = new Uint8Array(await file.arrayBuffer());
  // Detect ZIP magic bytes "PK\x03\x04" or .zip extension
  const isZip =
    name.endsWith('.zip') ||
    (buf.byteLength >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04);

  if (isZip) {
    return parseZipBackupBytes(buf);
  }

  const text = strFromU8(buf);
  const parsed = JSON.parse(text) as Partial<MenNoteBackupPayload>;
  if (parsed.app !== 'men-note' || !Array.isArray(parsed.entries)) {
    throw new Error('这个文件不是有效的《吃面手账》备份文件（支持 .zip 或 .json）');
  }
  return {
    format: 'json-v1',
    exportedAt: parsed.exportedAt || new Date().toISOString(),
    complete: true,
    entries: validateEntriesArray(parsed.entries),
    wishes: validateWishesArray(parsed.wishes),
    draft: null,
    missingMediaCount: 0,
  };
}

function entryFingerprint(e: NoodleEntry): string {
  return JSON.stringify({
    noodleName: e.noodleName,
    shopName: e.shopName,
    overallScore: e.overallScore,
    note: e.note,
    eatenAt: e.eatenAt,
    price: e.price ?? null,
    revisit: e.revisit,
    trashedAt: e.trashedAt ?? null,
    photoCount: e.photos.length,
  });
}

function wishFingerprint(w: WishItem): string {
  return JSON.stringify({
    shopName: w.shopName,
    recommendedNoodle: w.recommendedNoodle,
    visited: w.visited,
    memo: w.memo ?? '',
    trashedAt: w.trashedAt ?? null,
  });
}

/**
 * R6: Non-destructive dry-run diff preview before applying any import.
 */
export function analyzeBackupImport(
  bundle: ParsedBackupBundle,
  existingEntries: NoodleEntry[],
  existingWishes: WishItem[]
): BackupDryRunAnalysis {
  const existingEntryMap = new Map(
    existingEntries.filter((e) => !e.isSample && !e.deletedAt).map((e) => [e.id, e])
  );
  const existingWishMap = new Map(
    existingWishes.filter((w) => !w.isSample && !w.deletedAt).map((w) => [w.id, w])
  );

  const addedEntries: NoodleEntry[] = [];
  const unchangedEntries: NoodleEntry[] = [];
  const conflictingEntries: Array<{ incoming: NoodleEntry; existing: NoodleEntry }> = [];

  for (const inc of bundle.entries) {
    const ex = existingEntryMap.get(inc.id);
    if (!ex) {
      addedEntries.push(inc);
    } else if (entryFingerprint(ex) === entryFingerprint(inc)) {
      unchangedEntries.push(inc);
    } else {
      conflictingEntries.push({ incoming: inc, existing: ex });
    }
  }

  const addedWishes: WishItem[] = [];
  const unchangedWishes: WishItem[] = [];
  const conflictingWishes: Array<{ incoming: WishItem; existing: WishItem }> = [];

  for (const inc of bundle.wishes) {
    const ex = existingWishMap.get(inc.id);
    if (!ex) {
      addedWishes.push(inc);
    } else if (wishFingerprint(ex) === wishFingerprint(inc)) {
      unchangedWishes.push(inc);
    } else {
      conflictingWishes.push({ incoming: inc, existing: ex });
    }
  }

  const trashedCount =
    bundle.entries.filter((e) => Boolean(e.trashedAt)).length +
    bundle.wishes.filter((w) => Boolean(w.trashedAt)).length;

  return {
    bundle,
    addedEntries,
    unchangedEntries,
    conflictingEntries,
    addedWishes,
    unchangedWishes,
    conflictingWishes,
    trashedCount,
    missingMediaCount: bundle.missingMediaCount,
  };
}

export async function applyBackupImport(
  analysis: BackupDryRunAnalysis,
  options: {
    mode: 'merge-active-space' | 'stage-local-only';
    conflictStrategy: 'keep-local' | 'overwrite-from-backup' | 'save-as-new';
    importDraft?: boolean;
    spaceId?: string;
    label?: string;
  }
): Promise<{ importedEntries: number; importedWishes: number; stagedId?: string }> {
  const spaceId = options.spaceId ?? getActiveSpaceId();

  if (options.mode === 'stage-local-only') {
    const batch: BackupStagingBatch = {
      id: crypto.randomUUID(),
      spaceId,
      label:
        options.label ||
        `离线备份副本 (${analysis.bundle.exportedAt.slice(0, 10)})`,
      createdAt: Date.now(),
      entryCount: analysis.bundle.entries.length,
      wishCount: analysis.bundle.wishes.length,
      entries: analysis.bundle.entries,
      wishes: analysis.bundle.wishes,
    };
    await saveBackupStagingBatch(batch);
    return {
      importedEntries: batch.entryCount,
      importedWishes: batch.wishCount,
      stagedId: batch.id,
    };
  }

  let importedEntries = 0;
  let importedWishes = 0;

  for (const e of analysis.addedEntries) {
    await saveEntry(
      {
        ...e,
        isSample: false,
        isPublicReview: false,
        serverVersion: 0,
      },
      { markDirty: true, spaceId }
    );
    importedEntries += 1;
  }

  for (const pair of analysis.conflictingEntries) {
    if (options.conflictStrategy === 'keep-local') continue;
    if (options.conflictStrategy === 'overwrite-from-backup') {
      await saveEntry(
        {
          ...pair.incoming,
          isSample: false,
          isPublicReview: false,
          serverVersion: pair.existing.serverVersion ?? 0,
          updatedAt: Date.now(),
        },
        { markDirty: true, spaceId }
      );
      importedEntries += 1;
    } else if (options.conflictStrategy === 'save-as-new') {
      await saveEntry(
        {
          ...pair.incoming,
          id: crypto.randomUUID(),
          noodleName: `${pair.incoming.noodleName}（备份副本）`,
          isSample: false,
          isPublicReview: false,
          serverVersion: 0,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        { markDirty: true, spaceId }
      );
      importedEntries += 1;
    }
  }

  for (const w of analysis.addedWishes) {
    await saveWish(
      {
        ...w,
        isSample: false,
        serverVersion: 0,
      },
      { markDirty: true, spaceId }
    );
    importedWishes += 1;
  }

  for (const pair of analysis.conflictingWishes) {
    if (options.conflictStrategy === 'keep-local') continue;
    if (options.conflictStrategy === 'overwrite-from-backup') {
      await saveWish(
        {
          ...pair.incoming,
          isSample: false,
          serverVersion: pair.existing.serverVersion ?? 0,
          updatedAt: Date.now(),
        },
        { markDirty: true, spaceId }
      );
      importedWishes += 1;
    } else if (options.conflictStrategy === 'save-as-new') {
      await saveWish(
        {
          ...pair.incoming,
          id: crypto.randomUUID(),
          isSample: false,
          serverVersion: 0,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        { markDirty: true, spaceId }
      );
      importedWishes += 1;
    }
  }

  if (options.importDraft && analysis.bundle.draft) {
    await saveDraft(analysis.bundle.draft, spaceId);
  }

  return { importedEntries, importedWishes };
}
