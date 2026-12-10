import { CORE_FIELDS, METADATA_FIELDS, type DoctorRecord } from '../types/schema';
import { deduplicateRecords } from './deduplicator';

const UTF8_BOM = '\uFEFF';

export function escapeCsvCell(value: string): string {
  const needsQuotes = /[",\r\n]/.test(value);
  if (!needsQuotes) return value;
  return `"${value.replace(/"/g, '""')}"`;
}

export function serializeRecordsToCsv(
  records: DoctorRecord[],
  includeMetadata: boolean
): string {
  const deduped = deduplicateRecords(records);
  const headers: string[] = includeMetadata
    ? [...CORE_FIELDS, ...METADATA_FIELDS]
    : [...CORE_FIELDS];

  const lines: string[] = [headers.map(escapeCsvCell).join(',')];

  for (const rec of deduped) {
    const rowValues: string[] = CORE_FIELDS.map((field) => rec.core[field] ?? '');
    if (includeMetadata) {
      const unmappedJson =
        Object.keys(rec.unmappedFields).length > 0 ? JSON.stringify(rec.unmappedFields) : '';
      rowValues.push(rec.profileUrl ?? '', rec.sourcePageUrl ?? '', rec.extractedAt ?? '', unmappedJson);
    }
    lines.push(rowValues.map(escapeCsvCell).join(','));
  }

  return UTF8_BOM + lines.join('\r\n');
}
