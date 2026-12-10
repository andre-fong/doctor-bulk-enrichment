import { describe, expect, it } from 'vitest';
import { serializeRecordsToCsv } from '@/lib/export/csv';
import { deduplicateRecords } from '@/lib/export/deduplicator';
import { createEmptyCoreFields, type DoctorRecord } from '@/lib/types/schema';

function makeRecord(partial: Partial<DoctorRecord['core']> & { id?: string; profileUrl?: string }): DoctorRecord {
  const core = { ...createEmptyCoreFields(), ...partial };
  return {
    id: partial.id ?? '1',
    dedupKey: '',
    core,
    profileUrl: partial.profileUrl ?? '',
    sourcePageUrl: 'https://registry.org/search',
    extractedAt: '2026-12-10T00:00:00.000Z',
    unmappedFields: {},
    warnings: [],
  };
}

describe('deduplicator & RFC 4180 UTF-8 BOM CSV serializer', () => {
  it('deduplicates records by Profile URL and merges missing fields', () => {
    const r1 = makeRecord({
      id: '1',
      Name: 'Dr. Alice Smith',
      Specialty: 'Cardiology',
      profileUrl: 'https://registry.org/doc/42/',
    });
    const r2 = makeRecord({
      id: '2',
      Name: 'Dr. Alice Smith',
      Location: 'Toronto General Hospital',
      profileUrl: 'https://registry.org/doc/42',
    });

    const deduped = deduplicateRecords([r1, r2]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].core.Specialty).toBe('Cardiology');
    expect(deduped[0].core.Location).toBe('Toronto General Hospital');
  });

  it('deduplicates records without distinct profile URL by Name + Location + Specialty', () => {
    const r1 = makeRecord({ id: '1', Name: 'Dr. Bob', Specialty: 'ENT', Location: 'Oslo' });
    const r2 = makeRecord({ id: '2', Name: 'dr. bob', Specialty: 'ent', Location: 'oslo' });
    expect(deduplicateRecords([r1, r2])).toHaveLength(1);
  });

  it('serializes RFC 4180 CSV with UTF-8 BOM, quoting, multiline addresses, and European/Nordic diacritics', () => {
    const rec = makeRecord({
      id: '1',
      Name: 'Dr. Søren Åström-Müller',
      Specialty: 'Gynækologi; "Obstetrics"',
      Location: 'Université de Montréal,\n123 Rue Saint-Denis, Montréal',
      Email: 'soren@example.dk',
    });
    rec.unmappedFields = { Fax: '+45 12 34 56 78' };

    const csv = serializeRecordsToCsv([rec], true);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Dr. Søren Åström-Müller');
    expect(csv).toContain('"Gynækologi; ""Obstetrics"""');
    expect(csv).toContain('"Université de Montréal,\n123 Rue Saint-Denis, Montréal"');
    expect(csv).toContain('Profile URL,Source Page URL,Extracted At,Unmapped Fields (JSON)');

    const csvNoMeta = serializeRecordsToCsv([rec], false);
    const headerLine = csvNoMeta.slice(1).split('\r\n')[0];
    expect(headerLine.split(',')).toHaveLength(11);
  });
});
