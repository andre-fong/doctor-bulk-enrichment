import { normalizeProfileUrl } from '../dom/fingerprint';
import type { DoctorRecord } from '../types/schema';

function normalizeKeyPart(val: string): string {
  return val
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.,]+$/g, '');
}

export function computeDedupKey(record: Pick<DoctorRecord, 'profileUrl' | 'sourcePageUrl' | 'core'>): string {
  const prof = normalizeProfileUrl(record.profileUrl);
  const src = normalizeProfileUrl(record.sourcePageUrl);
  // Use Profile URL when it is distinct from the search results URL
  if (prof && prof !== src) {
    return `url:${prof}`;
  }
  const name = normalizeKeyPart(record.core.Name);
  const location = normalizeKeyPart(record.core.Location);
  const specialty = normalizeKeyPart(record.core.Specialty);
  return `key:${name}|${location}|${specialty}`;
}

export function deduplicateRecords(records: DoctorRecord[]): DoctorRecord[] {
  const map = new Map<string, DoctorRecord>();
  for (const rec of records) {
    const key = rec.dedupKey || computeDedupKey(rec);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, rec);
      continue;
    }
    // Merge missing fields into existing record
    const mergedCore = { ...existing.core };
    for (const [k, v] of Object.entries(rec.core) as Array<[keyof typeof mergedCore, string]>) {
      if (!mergedCore[k] && v) {
        mergedCore[k] = v;
      }
    }
    map.set(key, {
      ...existing,
      core: mergedCore,
      unmappedFields: { ...existing.unmappedFields, ...rec.unmappedFields },
    });
  }
  return Array.from(map.values());
}
