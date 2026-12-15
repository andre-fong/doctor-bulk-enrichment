import { describe, expect, it } from 'vitest';
import {
  extractEmailsFromText,
  extractPhonesFromText,
  normalizeDate,
  normalizeSex,
  parseCompositeDegreeText,
} from '@/lib/extraction/patterns';

describe('patterns & normalization', () => {
  it('extracts emails and deduplicates case-insensitively', () => {
    const emails = extractEmailsFromText(
      'Contact dr.a@clinic.org, DR.A@clinic.org or info@hospital.co.uk.'
    );
    expect(emails).toEqual(['dr.a@clinic.org', 'info@hospital.co.uk']);
  });

  it('extracts international phone numbers while ignoring dates', () => {
    const phones = extractPhonesFromText(
      'Licensed 2020-05-12, DOB 05/04/1980, Tel: +49 30 1234567, Alt: (416) 555-0142 ext. 204'
    );
    expect(phones).toEqual(['+49 30 1234567', '(416) 555-0142 ext. 204']);
  });

  it('normalizes multilingual sex labels', () => {
    expect(normalizeSex('Homme')).toBe('Male');
    expect(normalizeSex('Männlich')).toBe('Male');
    expect(normalizeSex('Mies')).toBe('Male');
    expect(normalizeSex('Weiblich')).toBe('Female');
    expect(normalizeSex('Kvinde')).toBe('Female');
    expect(normalizeSex('Nainen')).toBe('Female');
    expect(normalizeSex('Divers')).toBe('Divers');
  });

  it('normalizes unambiguous dates to ISO YYYY-MM-DD or YYYY and preserves ambiguous numeric dates verbatim', () => {
    expect(normalizeDate('2018-04-15')).toBe('2018-04-15');
    expect(normalizeDate('2014')).toBe('2014');
    expect(normalizeDate('15. April 2018')).toBe('2018-04-15');
    expect(normalizeDate('15 avril 2018')).toBe('2018-04-15');
    expect(normalizeDate('April 15, 2018')).toBe('2018-04-15');
    expect(normalizeDate('15. huhtikuuta 2018')).toBe('2018-04-15');
    expect(normalizeDate('23/04/2018')).toBe('2018-04-23');
    expect(normalizeDate('04/23/2018')).toBe('2018-04-23');

    // Ambiguous dates must NOT be guessed
    expect(normalizeDate('05/04/2018')).toBe('05/04/2018');
    expect(normalizeDate('05.04.2018')).toBe('05.04.2018');
    expect(normalizeDate('03-08-2019')).toBe('03-08-2019');
    expect(normalizeDate('Not available')).toBe('');
  });

  it('splits composite medical school and graduation year strings', () => {
    expect(parseCompositeDegreeText('University of Toronto (2012)')).toEqual({
      school: 'University of Toronto',
      date: '2012',
    });
    expect(parseCompositeDegreeText('Karolinska Institutet - 2010-06-15')).toEqual({
      school: 'Karolinska Institutet',
      date: '2010-06-15',
    });
    expect(parseCompositeDegreeText('MD - 2014 - University of Toronto')).toEqual({
      school: 'University of Toronto',
      date: '2014',
    });
    expect(parseCompositeDegreeText('MB BS - 2001 - University of Leicester')).toEqual({
      school: 'University of Leicester',
      date: '2001',
    });
    expect(parseCompositeDegreeText('2014 - University of Toronto')).toEqual({
      school: 'University of Toronto',
      date: '2014',
    });
    expect(parseCompositeDegreeText('University of Toronto - 2014 - MD')).toEqual({
      school: 'University of Toronto',
      date: '2014',
    });
    expect(parseCompositeDegreeText('MD - 2014-06-15 - University of Toronto')).toEqual({
      school: 'University of Toronto',
      date: '2014-06-15',
    });
  });
});
