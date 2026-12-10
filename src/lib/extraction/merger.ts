import { computeRecordWarnings } from '../storage/db';
import { computeDedupKey } from '../export/deduplicator';
import type { ExtractedDetailPayload, KvPair } from '../types/messages';
import {
  CORE_FIELDS,
  createEmptyCoreFields,
  type DoctorCoreFields,
  type DoctorRecord,
} from '../types/schema';
import { mapKvPairsToFields } from './field-mapper';
import { isFaxLabel, mapLabelToCoreField, normalizeLabel } from './synonyms';

function mergeStringsDistinct(a: string, b: string): string {
  const items = [...a.split(';'), ...b.split(';')]
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out.join('; ');
}

export interface MergeInputs {
  recordId: string;
  profileUrl: string;
  sourcePageUrl: string;
  summaryData: Partial<DoctorCoreFields>;
  summaryUnmapped?: Record<string, string>;
  summaryEmails?: string[];
  summaryPhones?: string[];
  summaryPairs?: KvPair[];
  detail?: ExtractedDetailPayload;
}

export function buildMergedDoctorRecord(input: MergeInputs): DoctorRecord {
  const detailMapped = input.detail
    ? mapKvPairsToFields({
        pairs: input.detail.pairs,
        fallbackName: input.detail.headingName,
        fallbackEmails: input.detail.emails,
        fallbackPhones: input.detail.phones,
        overrideValues: input.detail.overrideValues,
      })
    : { core: createEmptyCoreFields(), unmappedFields: {} };

  const summaryPairs: KvPair[] = input.summaryPairs ? [...input.summaryPairs] : [];
  for (const field of CORE_FIELDS) {
    const val = input.summaryData[field]?.trim();
    if (val) {
      summaryPairs.push({ label: field, value: val, source: 'summary' });
    }
  }

  const summaryMapped = mapKvPairsToFields({
    pairs: summaryPairs,
    fallbackName: input.summaryData.Name,
    fallbackEmails: input.summaryEmails,
    fallbackPhones: input.summaryPhones,
  });

  const mergedCore = createEmptyCoreFields();
  const multiFields = new Set(['Specialty', 'Sub-specialty', 'Location', 'Email', 'Phone number']);

  for (const field of CORE_FIELDS) {
    const detailVal = detailMapped.core[field].trim();
    const summaryVal = summaryMapped.core[field].trim();

    if (detailVal && summaryVal) {
      if (multiFields.has(field)) {
        mergedCore[field] = mergeStringsDistinct(detailVal, summaryVal);
      } else {
        mergedCore[field] = detailVal;
      }
    } else {
      mergedCore[field] = detailVal || summaryVal;
    }
  }

  const unmappedFields: Record<string, string> = {};
  if (input.summaryUnmapped) {
    for (const [k, v] of Object.entries(input.summaryUnmapped)) {
      const mapped = mapLabelToCoreField(k);
      if ((!mapped || isFaxLabel(normalizeLabel(k))) && v.trim()) {
        unmappedFields[k] = v.trim();
      }
    }
  }
  for (const [k, v] of Object.entries(summaryMapped.unmappedFields)) {
    if (v.trim()) unmappedFields[k] = v.trim();
  }
  for (const [k, v] of Object.entries(detailMapped.unmappedFields)) {
    if (v.trim()) unmappedFields[k] = v.trim();
  }

  const profileUrl = input.detail?.url || input.profileUrl || '';
  const record: DoctorRecord = {
    id: input.recordId,
    dedupKey: '',
    core: mergedCore,
    profileUrl,
    sourcePageUrl: input.sourcePageUrl,
    extractedAt: new Date().toISOString(),
    unmappedFields,
    warnings: [],
  };

  record.dedupKey = computeDedupKey(record);
  record.warnings = computeRecordWarnings(record);
  return record;
}
