import {
  CORE_FIELDS,
  createEmptyCoreFields,
  type CoreFieldName,
  type DoctorCoreFields,
} from '../types/schema';
import type { KvPair } from '../types/messages';
import {
  extractEmailsFromText,
  extractPhonesFromText,
  normalizeDate,
  normalizeSex,
  parseCompositeDegreeText,
} from './patterns';
import {
  isClinicalPracticeTypeValue,
  isFallbackSpecialtyLabel,
  isFaxLabel,
  mapLabelToCoreField,
  normalizeLabel,
} from './synonyms';

function appendUnmappedField(
  unmappedFields: Record<string, string>,
  label: string,
  value: string
): void {
  if (!unmappedFields[label]) {
    unmappedFields[label] = value;
  } else if (!unmappedFields[label].toLowerCase().includes(value.toLowerCase())) {
    unmappedFields[label] = `${unmappedFields[label]}; ${value}`;
  }
}

const MULTI_VALUE_FIELDS = new Set<CoreFieldName>([
  'Specialty',
  'Sub-specialty',
  'Location',
  'Email',
  'Phone number',
]);

function splitAndAddDistinct(target: string[], rawValue: string): void {
  const parts = rawValue
    .split(/\s*;\s*|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!target.some((existing) => existing.toLowerCase() === key)) {
      target.push(part);
    }
  }
}

export interface MappedFieldResult {
  core: DoctorCoreFields;
  unmappedFields: Record<string, string>;
}

export function mapKvPairsToFields(params: {
  pairs: KvPair[];
  fallbackName?: string;
  fallbackEmails?: string[];
  fallbackPhones?: string[];
  overrideValues?: Partial<DoctorCoreFields>;
}): MappedFieldResult {
  const buckets: Record<CoreFieldName, string[]> = {
    Name: [],
    Specialty: [],
    'Sub-specialty': [],
    Location: [],
    DOB: [],
    Sex: [],
    Email: [],
    'Phone number': [],
    'Date of medical degree': [],
    'Location of medical degree': [],
    'Date of license': [],
  };
  const unmappedFields: Record<string, string> = {};
  const fallbackSpecialtyPairs: KvPair[] = [];

  for (const pair of params.pairs) {
    const label = pair.label.trim();
    const value = pair.value.trim();
    if (!label || !value) continue;

    // Never map Fax to Phone number; preserve in unmappedFields
    if (isFaxLabel(normalizeLabel(label))) {
      if (!unmappedFields[label]) unmappedFields[label] = value;
      continue;
    }

    const mapped = mapLabelToCoreField(label);
    if (!mapped) {
      if (isFallbackSpecialtyLabel(label)) {
        fallbackSpecialtyPairs.push(pair);
      } else {
        appendUnmappedField(unmappedFields, label, value);
      }
      continue;
    }

    if (mapped === 'Email') {
      const emails = extractEmailsFromText(value);
      if (emails.length > 0) {
        for (const e of emails) splitAndAddDistinct(buckets.Email, e);
      } else {
        splitAndAddDistinct(buckets.Email, value);
      }
      continue;
    }

    if (mapped === 'Phone number') {
      const phones = extractPhonesFromText(value);
      if (phones.length > 0) {
        for (const p of phones) splitAndAddDistinct(buckets['Phone number'], p);
      } else if (value.replace(/\D/g, '').length >= 7) {
        splitAndAddDistinct(buckets['Phone number'], value);
      }
      continue;
    }

    if (mapped === 'Sex') {
      const sex = normalizeSex(value);
      if (sex) splitAndAddDistinct(buckets.Sex, sex);
      continue;
    }

    if (mapped === 'DOB' || mapped === 'Date of license') {
      const dt = normalizeDate(value);
      if (dt) splitAndAddDistinct(buckets[mapped], dt);
      else if (value) {
        // If labeled as a date field but no recognizable date, preserve verbatim in unmapped if unused
        if (!unmappedFields[label]) unmappedFields[label] = value;
      }
      continue;
    }

    if (mapped === 'Location of medical degree') {
      const segments = value
        .split(/\s*;\s*|\n+/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const seg of segments) {
        const parsed = parseCompositeDegreeText(seg);
        if (parsed.school) splitAndAddDistinct(buckets['Location of medical degree'], parsed.school);
        if (parsed.date) splitAndAddDistinct(buckets['Date of medical degree'], parsed.date);
      }
      continue;
    }

    if (mapped === 'Date of medical degree') {
      const parsed = parseCompositeDegreeText(value);
      const dt = normalizeDate(parsed.date || value);
      if (dt) {
        splitAndAddDistinct(buckets['Date of medical degree'], dt);
        if (parsed.school && parsed.school !== value && !/\d{4}/.test(parsed.school)) {
          splitAndAddDistinct(buckets['Location of medical degree'], parsed.school);
        }
      }
      continue;
    }

    splitAndAddDistinct(buckets[mapped], value);
  }

  if (fallbackSpecialtyPairs.length > 0) {
    const canUseFallback = buckets.Specialty.length === 0;
    for (const pair of fallbackSpecialtyPairs) {
      const label = pair.label.trim();
      const value = pair.value.trim();
      if (canUseFallback && isClinicalPracticeTypeValue(value)) {
        splitAndAddDistinct(buckets.Specialty, value);
      } else {
        appendUnmappedField(unmappedFields, label, value);
      }
    }
  }

  // Fallback heading name if no explicit Name label existed
  if (buckets.Name.length === 0 && params.fallbackName?.trim()) {
    buckets.Name.push(params.fallbackName.trim());
  }

  // Fallback emails / phones discovered via mailto/tel or detail scan
  if (params.fallbackEmails) {
    for (const e of params.fallbackEmails) {
      splitAndAddDistinct(buckets.Email, e);
    }
  }
  if (params.fallbackPhones) {
    for (const ph of params.fallbackPhones) {
      const normalized = extractPhonesFromText(ph);
      for (const item of normalized) splitAndAddDistinct(buckets['Phone number'], item);
    }
  }

  const core = createEmptyCoreFields();
  for (const field of CORE_FIELDS) {
    const vals = buckets[field];
    if (vals.length === 0) {
      core[field] = '';
    } else if (MULTI_VALUE_FIELDS.has(field)) {
      core[field] = vals.join('; ');
    } else {
      core[field] = vals[0];
    }
  }

  // Tier 2 field overrides take highest priority
  if (params.overrideValues) {
    for (const field of CORE_FIELDS) {
      const overrideVal = params.overrideValues[field]?.trim();
      if (!overrideVal) continue;
      if (field === 'Sex') {
        core[field] = normalizeSex(overrideVal);
      } else if (field === 'DOB' || field === 'Date of medical degree' || field === 'Date of license') {
        core[field] = normalizeDate(overrideVal) || overrideVal;
      } else {
        core[field] = overrideVal;
      }
    }
  }

  return { core, unmappedFields };
}
