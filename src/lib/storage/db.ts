import { CORE_FIELDS, type CoreFieldName, type DoctorRecord, type SkippedItem } from '../types/schema';

const DB_NAME = 'med_directory_extractor_db';
const DB_VERSION = 1;
const RECORDS_STORE = 'records';
const SKIPPED_STORE = 'skipped';

const MULTI_VALUE_MERGE_FIELDS = new Set<CoreFieldName>([
  'Specialty',
  'Sub-specialty',
  'Location',
  'Email',
  'Phone number',
]);

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(RECORDS_STORE)) {
        const records = db.createObjectStore(RECORDS_STORE, { keyPath: 'id' });
        records.createIndex('dedupKey', 'dedupKey', { unique: false });
      }
      if (!db.objectStoreNames.contains(SKIPPED_STORE)) {
        db.createObjectStore(SKIPPED_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function mergeMultiValues(existing: string, incoming: string): string {
  const parts = [...existing.split(';'), ...incoming.split(';')]
    .map((p) => p.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(part);
    }
  }
  return result.join('; ');
}

export function computeRecordWarnings(record: DoctorRecord): CoreFieldName[] {
  const warnings: CoreFieldName[] = [];
  if (!record.core.Name.trim()) warnings.push('Name');
  if (!record.core.Specialty.trim()) warnings.push('Specialty');
  if (!record.core.Location.trim()) warnings.push('Location');
  return warnings;
}

export function mergeDoctorRecords(existing: DoctorRecord, incoming: DoctorRecord): DoctorRecord {
  const core = { ...existing.core };
  for (const field of CORE_FIELDS) {
    const curVal = core[field].trim();
    const newVal = incoming.core[field].trim();
    if (!newVal) continue;
    if (!curVal) {
      core[field] = newVal;
    } else if (MULTI_VALUE_MERGE_FIELDS.has(field)) {
      core[field] = mergeMultiValues(curVal, newVal);
    }
  }

  const unmappedFields: Record<string, string> = {
    ...existing.unmappedFields,
    ...incoming.unmappedFields,
  };

  const merged: DoctorRecord = {
    ...existing,
    core,
    profileUrl: existing.profileUrl || incoming.profileUrl,
    sourcePageUrl: existing.sourcePageUrl || incoming.sourcePageUrl,
    unmappedFields,
    warnings: [],
  };
  merged.warnings = computeRecordWarnings(merged);
  return merged;
}

interface StoredRecord extends DoctorRecord {
  seq?: number;
}

interface StoredSkipped extends SkippedItem {
  seq?: number;
}

export async function upsertRecord(
  record: DoctorRecord
): Promise<{ inserted: boolean; duplicate: boolean; mergedRecord: DoctorRecord }> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(RECORDS_STORE, 'readwrite');
      const store = tx.objectStore(RECORDS_STORE);
      const index = store.index('dedupKey');
      const getByDedup = index.getAll(IDBKeyRange.only(record.dedupKey));

      getByDedup.onsuccess = () => {
        const matches = getByDedup.result as StoredRecord[];
        if (matches.length > 0) {
          const existing = matches[0];
          const merged = mergeDoctorRecords(existing, record);
          const toPut: StoredRecord = { ...merged, seq: existing.seq };
          store.put(toPut);
          tx.oncomplete = () =>
            resolve({ inserted: false, duplicate: true, mergedRecord: merged });
        } else {
          const countReq = store.count();
          countReq.onsuccess = () => {
            const toPut: StoredRecord = { ...record, seq: Date.now() * 1000 + (countReq.result % 1000) };
            store.put(toPut);
            tx.oncomplete = () =>
              resolve({ inserted: true, duplicate: false, mergedRecord: record });
          };
        }
      };

      tx.onerror = () => reject(tx.error ?? new Error('Failed to upsert record'));
    });
  } finally {
    db.close();
  }
}

export async function getAllRecords(): Promise<DoctorRecord[]> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(RECORDS_STORE, 'readonly');
      const store = tx.objectStore(RECORDS_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredRecord[]).sort(
          (a, b) => (a.seq ?? 0) - (b.seq ?? 0) || a.extractedAt.localeCompare(b.extractedAt)
        );
        resolve(rows.map(({ seq: _seq, ...rest }) => rest));
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read records'));
    });
  } finally {
    db.close();
  }
}

export async function addSkippedItem(item: SkippedItem): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SKIPPED_STORE, 'readwrite');
      const store = tx.objectStore(SKIPPED_STORE);
      const countReq = store.count();
      countReq.onsuccess = () => {
        const toPut: StoredSkipped = { ...item, seq: Date.now() * 1000 + (countReq.result % 1000) };
        store.put(toPut);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save skipped item'));
    });
  } finally {
    db.close();
  }
}

export async function getAllSkippedItems(): Promise<SkippedItem[]> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(SKIPPED_STORE, 'readonly');
      const store = tx.objectStore(SKIPPED_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredSkipped[]).sort(
          (a, b) => (a.seq ?? 0) - (b.seq ?? 0) || a.timestamp.localeCompare(b.timestamp)
        );
        resolve(rows.map(({ seq: _seq, ...rest }) => rest));
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read skipped items'));
    });
  } finally {
    db.close();
  }
}

export async function clearAllDbData(): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([RECORDS_STORE, SKIPPED_STORE], 'readwrite');
      tx.objectStore(RECORDS_STORE).clear();
      tx.objectStore(SKIPPED_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear IndexedDB'));
    });
  } finally {
    db.close();
  }
}
