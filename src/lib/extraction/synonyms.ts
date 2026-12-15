import type { CoreFieldName } from '../types/schema';

export function normalizeLabel(raw: string): string {
  return raw
    .replace(/[:：*]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function foldDiacritics(str: string): string {
  return str
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss');
}

const FAX_GUARD_RE = /\b(fax|telefax|télécopieur|telecopieur|faks|faksi|facsimile|printer)\b/i;
const ID_GUARD_RE =
  /\b(number|no\.?|#|id|code|cpso|npi|gmc|hpr|numéro|numero|nummer|tunnus|register\s*id|reg\.?\s*no)\b/i;
const EXPIRY_GUARD_RE =
  /\b(expir|expires|expiry|valid\s*(to|until)|renewal|renewed|gültig\s*bis|ablauf|scadenza|utløp|utgår|voimassa)\b/i;

export function isFaxLabel(label: string): boolean {
  return FAX_GUARD_RE.test(label);
}

export function isNonDateLicenseLabel(label: string): boolean {
  const norm = normalizeLabel(label);
  if (EXPIRY_GUARD_RE.test(norm)) return true;
  if (ID_GUARD_RE.test(norm) && !/\b(date|datum|data|dato|päivä|år|year)\b/i.test(norm)) {
    return true;
  }
  return false;
}

interface FieldSynonymRule {
  field: CoreFieldName;
  exact: string[];
  patterns: RegExp[];
  guard?: (normLabel: string) => boolean;
}

const FIELD_SYNONYM_RULES: FieldSynonymRule[] = [
  {
    field: 'Date of medical degree',
    exact: [
      'date of medical degree',
      'medical degree date',
      'graduation date',
      'graduation year',
      'year of graduation',
      'degree year',
      'date of graduation',
      'qualification date',
      'year of qualification',
      'md year',
      'md date',
      'date du diplôme',
      'date de diplôme',
      'année de diplôme',
      "année d'obtention",
      'diplôme obtenu en',
      'promotionsdatum',
      'promotionsjahr',
      'studienabschluss',
      'examinationsdatum',
      'approbationsjahr',
      'abschlussjahr',
      'data di laurea',
      'anno di laurea',
      'dato for uddannelse',
      'eksamensår',
      'eksamensdato',
      'uddannelsesår',
      'utdanningsår',
      'examensår',
      'examensdatum',
      'läkarexamen',
      'valmistumisvuosi',
      'valmistumispäivä',
      'tutkinnon suoritusaika',
    ],
    patterns: [
      /\b(medical\s+degree|graduation|graduated|laurea|promotions|diplôme|eksamen|examens|valmistum)\b.*\b(date|year|datum|data|dato|år|année|anno|vuosi|päivä)\b/i,
      /\b(date|year|datum|data|dato|år|année|anno|vuosi|päivä)\b.*\b(medical\s+degree|graduation|graduated|laurea|diplôme|eksamen|examens)\b/i,
    ],
  },
  {
    field: 'Location of medical degree',
    exact: [
      'location of medical degree',
      'medical school',
      'school of medicine',
      'graduating school',
      'degree school',
      'alma mater',
      'university',
      'medical university',
      'institution',
      'qualification institution',
      'education',
      'medical education',
      'education and degree',
      'education & degree',
      'education and degrees',
      'education & degrees',
      'faculté de médecine',
      'école de médecine',
      'université',
      'établissement de formation',
      'universität',
      'hochschule',
      'studienort',
      'ausbildungsort',
      'medizinische fakultät',
      'università',
      'ateneo',
      'sede di laurea',
      'facoltà di medicina',
      'uddannelsessted',
      'universitet',
      'lærested',
      'utdanningssted',
      'lärosäte',
      'yliopisto',
      'oppilaitos',
      'koulutuspaikka',
    ],
    patterns: [
      /\b(medical\s+school|school\s+of\s+medicine|alma\s+mater|facult[éà]\s+de|sede\s+di\s+laurea|uddannelsessted|utdanningssted|lärosäte|koulutuspaikka)\b/i,
      /\b(graduating|degree|medical)\s+(institution|university|school|location)\b/i,
      /^education\s*(?:and|&|\/)\s*degrees?$/i,
    ],
  },
  {
    field: 'Date of license',
    exact: [
      'date of license',
      'date of licence',
      'license date',
      'licence date',
      'registration date',
      'date of registration',
      'initial registration',
      'initial registration date',
      'date licensed',
      'first registered',
      'issue date',
      'original issue date',
      'effective date',
      'date de permis',
      "date d'inscription",
      "date d'autorisation",
      'date de licence',
      'zulassungsdatum',
      'approbationsdatum',
      'eintragungsdatum',
      'registrierungsdatum',
      'data iscrizione',
      'data di iscrizione',
      'data abilitazione',
      'autorisationsdato',
      'registreringsdato',
      'legitimationsdatum',
      'legitimation datum',
      'laillistamispäivä',
      'rekisteröintipäivä',
      'ammattioikeuden myöntämispäivä',
    ],
    patterns: [
      /\b(licen[cs]e|registration|registered|zulassung|approbation|iscrizione|autorisation|legitimation|laillistamis|rekisteröinti)\b.*\b(date|datum|data|dato|päivä)\b/i,
      /\b(date|datum|data|dato|päivä)\b.*\b(licen[cs]e|registration|registered|permis|inscription|autorisation|iscrizione)\b/i,
    ],
    guard: (norm) => !isNonDateLicenseLabel(norm),
  },
  {
    field: 'Sub-specialty',
    exact: [
      'sub-specialty',
      'subspecialty',
      'sub-specialties',
      'subspecialties',
      'sub speciality',
      'sub-speciality',
      'area of focus',
      'areas of focus',
      'focused practice',
      'clinical interest',
      'clinical interests',
      'surspécialité',
      'sous-spécialité',
      'sous-specialite',
      'schwerpunkt',
      'schwerpunktbezeichnung',
      'zusatzbezeichnung',
      'subspecializzazione',
      'sub-specializzazione',
      'subspeciale',
      'subspesialitet',
      'subspecialitet',
      'lisäpätevyys',
      'erityispätevyys',
    ],
    patterns: [
      /\b(sub-?specialt|surspécialit|sous-spécialit|schwerpunkt|zusatzbezeichnung|subspecial|subspesial|lisäpätevyys|erityispätevyys)\b/i,
    ],
  },
  {
    field: 'Specialty',
    exact: [
      'specialty',
      'specialties',
      'speciality',
      'specialities',
      'primary specialty',
      'medical specialty',
      'practice discipline',
      'practice disciplines',
      'discipline',
      'disciplines',
      'department',
      'division',
      'divisions',
      'spécialité',
      'spécialités',
      'fachgebiet',
      'fachgebiete',
      'fachrichtung',
      'facharztbezeichnung',
      'fachbereich',
      'specializzazione',
      'specializzazioni',
      'specialità',
      'speciale',
      'hovedspeciale',
      'spesialitet',
      'spesialiteter',
      'specialitet',
      'specialiteter',
      'erikoisala',
      'erikoisalat',
    ],
    patterns: [
      /^(primary\s+)?(medical\s+)?special(ty|ties|ity|ities)$/i,
      /\b(spécialit|fachgebiet|fachrichtung|facharzt|specializzazion|specialità|hovedspeciale|spesialitet|specialitet|erikoisala)\b/i,
    ],
  },
  {
    field: 'DOB',
    exact: [
      'dob',
      'd.o.b',
      'date of birth',
      'birth date',
      'birthdate',
      'born',
      'birth year',
      'year of birth',
      'date de naissance',
      'né le',
      'née le',
      'geburtsdatum',
      'geboren',
      'geburtsjahr',
      'data di nascita',
      'nato il',
      'nata il',
      'fødselsdato',
      'fødselsår',
      'födelsedatum',
      'född',
      'syntymäaika',
      'syntymävuosi',
    ],
    patterns: [
      /\b(date\s+of\s+birth|birth\s*date|birth\s*year|date\s+de\s+naissance|geburtsdatum|geburtsjahr|data\s+di\s+nascita|fødselsdato|födelsedatum|syntymäaika|syntymävuosi)\b/i,
    ],
  },
  {
    field: 'Sex',
    exact: [
      'sex',
      'gender',
      'sexe',
      'genre',
      'geschlecht',
      'sesso',
      'genere',
      'køn',
      'kjønn',
      'kön',
      'sukupuoli',
    ],
    patterns: [/^(sex|gender|sexe|geschlecht|sesso|køn|kjønn|kön|sukupuoli)$/i],
  },
  {
    field: 'Email',
    exact: [
      'email',
      'e-mail',
      'email address',
      'e-mail address',
      'courriel',
      'adresse courriel',
      'e-mail-adresse',
      'email-adresse',
      'posta elettronica',
      'indirizzo email',
      'e-post',
      'epost',
      'e-postadresse',
      'e-postadress',
      'sähköposti',
      'sähköpostiosoite',
    ],
    patterns: [
      /\b(e-?mail|courriel|posta\s+elettronica|e-?post|sähköposti)\b/i,
    ],
  },
  {
    field: 'Phone number',
    exact: [
      'phone',
      'phone number',
      'telephone',
      'tel',
      'office phone',
      'practice phone',
      'work phone',
      'contact phone',
      'contact number',
      'téléphone',
      'telephone',
      'numéro de téléphone',
      'telefon',
      'telefonnummer',
      'rufnummer',
      'telefono',
      'numero di telefono',
      'telefonnr',
      'telefonnummer',
      'puhelin',
      'puhelinnumero',
    ],
    patterns: [
      /\b(phone|telephone|téléphone|telefon|telefono|puhelin|rufnummer)\b/i,
      /^tel\.?$/i,
    ],
    guard: (norm) => !isFaxLabel(norm),
  },
  {
    field: 'Location',
    exact: [
      'location',
      'locations',
      'primary location',
      'practice location',
      'hospital',
      'primary hospital',
      'clinic',
      'facility',
      'city',
      'address',
      'practice address',
      'office address',
      'workplace',
      'affiliation',
      'site',
      'lieu',
      'ville',
      'hôpital',
      'clinique',
      'adresse',
      'adresse de pratique',
      'standort',
      'ort',
      'stadt',
      'krankenhaus',
      'klinik',
      'praxisadresse',
      'sede',
      'città',
      'ospedale',
      'clinica',
      'indirizzo',
      'sted',
      'by',
      'sygehus',
      'arbeidssted',
      'sykehus',
      'plats',
      'stad',
      'sjukhus',
      'mottagning',
      'sijainti',
      'paikkakunta',
      'kaupunki',
      'sairaala',
      'klinikka',
      'osoite',
    ],
    patterns: [
      /\b(location|hospital|clinic|address|city|standort|krankenhaus|praxisadresse|ospedale|indirizzo|sygehus|sykehus|sjukhus|mottagning|sijainti|sairaala|osoite|hôpital|clinique)\b/i,
    ],
  },
  {
    field: 'Name',
    exact: [
      'name',
      'full name',
      'physician',
      'physician name',
      'doctor',
      'doctor name',
      'practitioner',
      'provider',
      'nom',
      'nom complet',
      'médecin',
      'docteur',
      'arzt',
      'ärztin',
      'vor- und nachname',
      'nome',
      'cognome',
      'nome e cognome',
      'medico',
      'dottore',
      'navn',
      'fulde navn',
      'læge',
      'lege',
      'namn',
      'läkare',
      'nimi',
      'koko nimi',
      'lääkäri',
    ],
    patterns: [
      /^(full\s+)?name$/i,
      /^(physician|doctor|practitioner|provider)\s*(name)?$/i,
      /^(nom\s+complet|vor-?\s*und\s*nachname|nome\s+e\s+cognome|fulde\s+navn|koko\s+nimi)$/i,
    ],
    guard: (norm) =>
      !/\b(preferred|former|previous|hospital|clinic|school|university|practice|facility)\b/i.test(norm),
  },
];

// Build lookup map including folded diacritics
const EXACT_LOOKUP = new Map<string, FieldSynonymRule>();
for (const rule of FIELD_SYNONYM_RULES) {
  for (const label of rule.exact) {
    const norm = normalizeLabel(label);
    if (!EXACT_LOOKUP.has(norm)) EXACT_LOOKUP.set(norm, rule);
    const folded = foldDiacritics(norm);
    if (!EXACT_LOOKUP.has(folded)) EXACT_LOOKUP.set(folded, rule);
  }
}

export function mapLabelToCoreField(rawLabel: string): CoreFieldName | null {
  const norm = normalizeLabel(rawLabel);
  if (!norm || norm.length > 75) return null;

  if (isFaxLabel(norm)) return null;

  const folded = foldDiacritics(norm);
  const exactRule = EXACT_LOOKUP.get(norm) ?? EXACT_LOOKUP.get(folded);
  if (exactRule) {
    if (!exactRule.guard || exactRule.guard(norm)) {
      return exactRule.field;
    }
    return null;
  }

  for (const rule of FIELD_SYNONYM_RULES) {
    if (rule.guard && !rule.guard(norm)) continue;
    for (const pattern of rule.patterns) {
      if (pattern.test(norm) || pattern.test(folded)) {
        return rule.field;
      }
    }
  }

  return null;
}

const FALLBACK_SPECIALTY_LABELS = new Set([
  'practice type',
  'type of practice',
  'types of practice',
  'type de pratique',
  'type d exercice',
  "type d'exercice",
]);

const NON_SPECIALTY_PRACTICE_TYPE_RE =
  /^(?:solo|group|private|public|hospital(?:-based)?|clinic(?:-based)?|office(?:-based)?|community|academic|teaching|research|administrative|locum|telehealth|telemedicine|virtual|outpatient|inpatient|full[- ]?time|part[- ]?time|independent|salaried|employed|self[- ]?employed|retired|inactive|non[- ]?clinical|mixed)(?:\s+practice)?$/i;

export function isFallbackSpecialtyLabel(rawLabel: string): boolean {
  const norm = normalizeLabel(rawLabel);
  if (!norm) return false;
  return (
    FALLBACK_SPECIALTY_LABELS.has(norm) ||
    FALLBACK_SPECIALTY_LABELS.has(foldDiacritics(norm))
  );
}

export function isClinicalPracticeTypeValue(rawValue: string): boolean {
  const clean = rawValue.replace(/\s+/g, ' ').trim();
  if (!clean) return false;
  return !NON_SPECIALTY_PRACTICE_TYPE_RE.test(clean);
}

export const INNER_TAB_KEYWORDS_RE =
  /\b(qualification|qualifications|education|training|credential|credentials|registration|registrations|licen[cs]e|licen[cs]ing|contact|practice|hospital|affiliat|formation|dipl[ôo]me|ausbildung|qualifikation|approbation|zulassung|formazione|laurea|iscrizione|uddannelse|autorisation|utdanning|utbildning|legitimation|koulutus|laillistaminen|rekisteröinti)\b/i;

export const INNER_TAB_BLOCKLIST_RE =
  /\b(back|return|print|logout|log\s*out|sign\s*out|search|close|delete|remove|edit|share|home|map|directions|conditions|discipline|complaint|disciplinary)\b/i;
