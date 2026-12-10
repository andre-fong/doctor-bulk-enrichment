export const CORE_FIELDS = [
  'Name',
  'Specialty',
  'Sub-specialty',
  'Location',
  'DOB',
  'Sex',
  'Email',
  'Phone number',
  'Date of medical degree',
  'Location of medical degree',
  'Date of license',
] as const;

export type CoreFieldName = (typeof CORE_FIELDS)[number];

export const METADATA_FIELDS = [
  'Profile URL',
  'Source Page URL',
  'Extracted At',
  'Unmapped Fields (JSON)',
] as const;

export type MetadataFieldName = (typeof METADATA_FIELDS)[number];

export type DoctorCoreFields = Record<CoreFieldName, string>;

export interface DoctorRecord {
  id: string;
  dedupKey: string;
  core: DoctorCoreFields;
  profileUrl: string;
  sourcePageUrl: string;
  extractedAt: string;
  unmappedFields: Record<string, string>;
  warnings: CoreFieldName[];
}

export interface SkippedItem {
  id: string;
  timestamp: string;
  pageNumber: number;
  sourcePageUrl: string;
  profileUrl?: string;
  summarySnippet: string;
  reason: string;
}

export function createEmptyCoreFields(): DoctorCoreFields {
  return {
    Name: '',
    Specialty: '',
    'Sub-specialty': '',
    Location: '',
    DOB: '',
    Sex: '',
    Email: '',
    'Phone number': '',
    'Date of medical degree': '',
    'Location of medical degree': '',
    'Date of license': '',
  };
}
