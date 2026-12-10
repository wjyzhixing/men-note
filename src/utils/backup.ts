import type { NoodleEntry, WishItem } from '../types/noodle';

export interface MenNoteBackupPayload {
  app: 'men-note';
  version: 1;
  exportedAt: string;
  entries: NoodleEntry[];
  wishes: WishItem[];
}

export function exportBackupToFile(entries: NoodleEntry[], wishes: WishItem[]): void {
  const payload: MenNoteBackupPayload = {
    app: 'men-note',
    version: 1,
    exportedAt: new Date().toISOString(),
    entries,
    wishes,
  };

  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const dateStr = new Date().toISOString().slice(0, 10);

  const link = document.createElement('a');
  link.href = url;
  link.download = `men-note-backup-${dateStr}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function parseBackupFile(file: File): Promise<{
  entries: NoodleEntry[];
  wishes: WishItem[];
}> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<MenNoteBackupPayload>;

  if (parsed.app !== 'men-note' || !Array.isArray(parsed.entries)) {
    throw new Error('这个文件不是有效的《吃面手账》备份文件哦');
  }

  const validEntries = parsed.entries.filter(
    (e): e is NoodleEntry =>
      typeof e === 'object' &&
      e !== null &&
      typeof e.id === 'string' &&
      typeof e.noodleName === 'string' &&
      typeof e.overallScore === 'number'
  );

  const validWishes = Array.isArray(parsed.wishes)
    ? parsed.wishes.filter(
        (w): w is WishItem =>
          typeof w === 'object' &&
          w !== null &&
          typeof w.id === 'string' &&
          typeof w.shopName === 'string'
      )
    : [];

  return { entries: validEntries, wishes: validWishes };
}
