import { foldDiacritics } from './synonyms';

const EMAIL_RE = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;
const PHONE_RE = /(?:(?:\+\s*\d{1,3}[\s.-]*)?(?:\(\d{1,4}\)|\d)[\d\s().-]{5,18}\d)(?:\s*(?:ext\.?|x|#)\s*\d{1,5})?/gi;

export function extractEmailsFromText(text: string): string[] {
  const matches = text.match(EMAIL_RE) ?? [];
  const seen = new Set<string>();
  const results: string[] = [];
  for (const m of matches) {
    const clean = m.trim().replace(/[.,;:!?]+$/, '');
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      results.push(clean);
    }
  }
  return results;
}

function looksLikeDateOrId(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (/^\d{4}[-./]\d{1,2}[-./]\d{1,2}$/.test(trimmed)) return true;
  if (/^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$/.test(trimmed)) return true;
  // Pure digits without separators that look like 8-digit YYYYMMDD
  if (/^(19|20)\d{6}$/.test(trimmed)) return true;
  return false;
}

export function extractPhonesFromText(text: string): string[] {
  const matches = text.match(PHONE_RE) ?? [];
  const seen = new Set<string>();
  const results: string[] = [];
  for (const raw of matches) {
    const clean = raw.trim().replace(/[.,;:!?]+$/, '');
    if (looksLikeDateOrId(clean)) continue;
    const digits = clean.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) continue;
    if (!seen.has(digits)) {
      seen.add(digits);
      results.push(clean);
    }
  }
  return results;
}

export function normalizeSex(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  const norm = foldDiacritics(clean.toLowerCase());

  if (/^(m|male|man|homme|masculin|mannlich|herr|uomo|maschio|mand|mann|mies)$/.test(norm)) {
    return 'Male';
  }
  if (/^(f|female|woman|femme|feminin|weiblich|frau|donna|femmina|kvinde|kvinne|kvinna|nainen)$/.test(norm)) {
    return 'Female';
  }
  if (/^(non-?binary|divers|other|altro|annet|annat|muu|x)$/.test(norm)) {
    return clean;
  }
  return clean;
}

const MONTH_MAP: Record<string, number> = {
  // English
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
  // French
  janvier: 1, janv: 1,
  fevrier: 2, fevr: 2,
  mars: 3,
  avril: 4, avr: 4,
  mai: 5,
  juin: 6,
  juillet: 7, juil: 7,
  aout: 8,
  septembre: 9,
  octobre: 10,
  novembre: 11,
  decembre: 12,
  // German
  januar: 1, janner: 1,
  februar: 2,
  marz: 3, maerz: 3,
  juni: 6,
  juli: 7,
  oktober: 10, okt: 10,
  dezember: 12, dez: 12,
  // Italian
  gennaio: 1, gen: 1,
  febbraio: 2,
  marzo: 3,
  aprile: 4,
  maggio: 5, mag: 5,
  giugno: 6, giu: 6,
  luglio: 7, lug: 7,
  agosto: 8, ago: 8,
  settembre: 9, set: 9,
  ottobre: 10, ott: 10,
  dicembre: 12, dic: 12,
  // Danish / Norwegian / Swedish
  januari: 1,
  februari: 2,
  marts: 3,
  maj: 5,
  augusti: 8,
  oktober_sc: 10,
  // Finnish (including partitive -ta/-tä stems)
  tammikuu: 1, tammikuuta: 1,
  helmikuu: 2, helmikuuta: 2,
  maaliskuu: 3, maaliskuuta: 3,
  huhtikuu: 4, huhtikuuta: 4,
  toukokuu: 5, toukokuuta: 5,
  kesakuu: 6, kesakuuta: 6,
  heinakuu: 7, heinakuuta: 7,
  elokuu: 8, elokuuta: 8,
  syyskuu: 9, syyskuuta: 9,
  lokakuu: 10, lokakuuta: 10,
  marraskuu: 11, marraskuuta: 11,
  joulukuu: 12, joulukuuta: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

export function normalizeDate(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // 1. ISO YYYY-MM-DD (optionally with time)
  const isoMatch = trimmed.match(/\b((?:19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // 2. Named month: "15 April 2018", "15. April 2018", "15. huhtikuuta 2018", "April 15, 2018"
  const folded = foldDiacritics(trimmed.toLowerCase());
  const dmyNamed = folded.match(/\b(\d{1,2})\.?\s+([a-z]+)\.?\s*,?\s*((?:19|20)\d{2})\b/);
  if (dmyNamed) {
    const d = Number(dmyNamed[1]);
    const monthNum = MONTH_MAP[dmyNamed[2]];
    const y = Number(dmyNamed[3]);
    if (monthNum && isValidCalendarDate(y, monthNum, d)) {
      return `${y}-${pad2(monthNum)}-${pad2(d)}`;
    }
  }
  const mdyNamed = folded.match(/\b([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*((?:19|20)\d{2})\b/);
  if (mdyNamed) {
    const monthNum = MONTH_MAP[mdyNamed[1]];
    const d = Number(mdyNamed[2]);
    const y = Number(mdyNamed[3]);
    if (monthNum && isValidCalendarDate(y, monthNum, d)) {
      return `${y}-${pad2(monthNum)}-${pad2(d)}`;
    }
  }

  // 3. Numeric A/B/YYYY, A.B.YYYY, A-B-YYYY (only normalize when strictly unambiguous!)
  const numMatch = trimmed.match(/\b(\d{1,2})([./-])(\d{1,2})\2((?:19|20)\d{2})\b/);
  if (numMatch) {
    const a = Number(numMatch[1]);
    const b = Number(numMatch[3]);
    const y = Number(numMatch[4]);
    if (a > 12 && b <= 12 && isValidCalendarDate(y, b, a)) {
      return `${y}-${pad2(b)}-${pad2(a)}`;
    }
    if (b > 12 && a <= 12 && isValidCalendarDate(y, a, b)) {
      return `${y}-${pad2(a)}-${pad2(b)}`;
    }
    if (a === b && a <= 12 && isValidCalendarDate(y, a, b)) {
      return `${y}-${pad2(a)}-${pad2(b)}`;
    }
    // Strictly ambiguous (both <= 12 and a !== b): return verbatim!
    return trimmed;
  }

  // 4. Standalone 4-digit year (e.g. "2014" or "MD (2014)")
  const yearOnly = trimmed.match(/^(?:year\s*:?\s*)?((?:19|20)\d{2})$/i);
  if (yearOnly) {
    return yearOnly[1];
  }

  // If there is a date-like string or year inside text, return trimmed verbatim if it contains a plausible year
  if (/\b(?:19|20)\d{2}\b/.test(trimmed)) {
    return trimmed;
  }

  return '';
}

const DEGREE_CREDENTIAL_RE =
  /^(?:m\.?d\.?|d\.?o\.?|m\.?b\.?,?\s*b\.?s\.?|m\.?b\.?,?\s*b\.?ch\.?(?:\s*b\.?a\.?o\.?)?|m\.?b\.?,?\s*ch\.?b\.?|b\.?m\.?,?\s*b\.?s\.?|b\.?m\.?,?\s*b\.?ch\.?|d\.?m\.?d\.?|d\.?d\.?s\.?|m\.?d\.?,?\s*c\.?m\.?|m\.?d\.?c\.?m\.?|ph\.?d\.?|dr\.?\s*med\.?|cand\.?\s*med\.?|l\.?m\.?c\.?c\.?|f\.?r\.?c\.?p\.?c\.?|f\.?r\.?c\.?s\.?c\.?)$/i;

function cleanDegreeSegment(s: string): string {
  return s
    .replace(/^[\s()[\],;|/–—-]+/, '')
    .replace(/[\s()[\],;|/–—-]+$/, '')
    .trim();
}

function pickSchoolAroundDate(beforeRaw: string, afterRaw: string): string {
  const before = cleanDegreeSegment(beforeRaw);
  const after = cleanDegreeSegment(afterRaw);
  if (!before) return after;
  if (!after) return before;
  if (DEGREE_CREDENTIAL_RE.test(before) && !DEGREE_CREDENTIAL_RE.test(after)) {
    return after;
  }
  if (DEGREE_CREDENTIAL_RE.test(after) && !DEGREE_CREDENTIAL_RE.test(before)) {
    return before;
  }
  return `${before} - ${after}`;
}

export function parseCompositeDegreeText(text: string): { school: string; date: string } {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return { school: '', date: '' };

  // Extract full date or 4-digit year in parentheses or after/between separators
  const fullDateMatch = clean.match(
    /\b((?:19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2})\b/
  );
  if (fullDateMatch) {
    const date = normalizeDate(fullDateMatch[1]);
    const idx = fullDateMatch.index ?? 0;
    const before = clean.slice(0, idx);
    const after = clean.slice(idx + fullDateMatch[0].length);
    return { school: pickSchoolAroundDate(before, after), date };
  }

  const yearMatch = clean.match(/(?:\(|,\s*|\s+[-–—]\s+|\s+in\s+|\s+)((?:19|20)\d{2})\)?$/);
  if (yearMatch) {
    const school = cleanDegreeSegment(clean.slice(0, yearMatch.index));
    return { school, date: yearMatch[1] };
  }

  const midYearMatch = clean.match(
    /^(?:(.+?)\s*(?:[-–—|/,]|\())?\s*((?:19|20)\d{2})\s*(?:[-–—|/,]|\))\s*(.+)$/
  );
  if (midYearMatch) {
    const school = pickSchoolAroundDate(midYearMatch[1] ?? '', midYearMatch[3] ?? '');
    return { school, date: midYearMatch[2] };
  }

  return { school: clean, date: '' };
}
