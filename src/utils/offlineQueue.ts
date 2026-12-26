import { JudicialMeasure } from '../types';

const QUEUE_KEY = 'per_offline_sync_queue_v1';

export type OfflineQueueItem =
  | {
      id: string;
      type: 'upsert_measure';
      measure: JudicialMeasure;
      createdAt: string;
    }
  | {
      id: string;
      type: 'delete_measure';
      measureId: string;
      pdfInfo?: { serverPdfUrl?: string; pdfFileName?: string };
      createdAt: string;
    };

export function readOfflineQueue(): OfflineQueueItem[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeOfflineQueue(items: OfflineQueueItem[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  } catch {}
}

export function enqueueOfflineItem(item: OfflineQueueItem): OfflineQueueItem[] {
  const current = readOfflineQueue();
  // Deduplicate by target measure ID so newer updates replace older queued edits
  const targetId = item.type === 'upsert_measure' ? item.measure.id : item.measureId;
  const filtered = current.filter((existing) => {
    const existingId = existing.type === 'upsert_measure' ? existing.measure.id : existing.measureId;
    return existingId !== targetId;
  });
  const next = [...filtered, item];
  writeOfflineQueue(next);
  return next;
}

export function clearOfflineQueue(): void {
  writeOfflineQueue([]);
}
