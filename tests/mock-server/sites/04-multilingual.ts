import { renderHtmlShell } from '../data';

interface MultilingualDoctor {
  id: string;
  name: string;
  lang: 'de' | 'da' | 'sv' | 'fi';
  fields: Array<[string, string]>;
  email: string;
  phone: string;
}

const MULTILINGUAL_DOCTORS: MultilingualDoctor[] = [
  {
    id: 'ml1',
    name: 'Dr. Jürgen Müller',
    lang: 'de',
    fields: [
      ['Fachgebiet', 'Kardiologie'],
      ['Schwerpunkt', 'Interventionelle Kardiologie'],
      ['Standort', 'Charité Berlin'],
      ['Geburtsdatum', '05/04/2018'], // ambiguous numeric date preserved verbatim
      ['Geschlecht', 'Männlich'],
      ['Ausbildungsort', 'Universität Heidelberg (2004)'],
      ['Zulassungsdatum', '15. April 2016'],
    ],
    email: 'jmueller@charite.de',
    phone: '+49 30 450 555 10',
  },
  {
    id: 'ml2',
    name: 'Dr. Mette Sørensen',
    lang: 'da',
    fields: [
      ['Speciale', 'Pædiatri'],
      ['Subspeciale', 'Neonatologi'],
      ['Sted', 'Rigshospitalet, København'],
      ['Fødselsdato', '1982-09-12'],
      ['Køn', 'Kvinde'],
      ['Uddannelsessted', 'Københavns Universitet (2009)'],
      ['Autorisationsdato', '2011-08-01'],
    ],
    email: 'msorensen@rigshospitalet.dk',
    phone: '+45 35 45 35 45',
  },
  {
    id: 'ml3',
    name: 'Dr. Åsa Åström',
    lang: 'sv',
    fields: [
      ['Specialitet', 'Neurologi'],
      ['Subspecialitet', 'Epileptologi'],
      ['Sjukhus', 'Karolinska Universitetssjukhuset, Stockholm'],
      ['Födelsedatum', '1979-11-20'],
      ['Kön', 'Kvinna'],
      ['Lärosäte', 'Karolinska Institutet (2006)'],
      ['Legitimationsdatum', '2008-05-15'],
    ],
    email: 'asa.astrom@karolinska.se',
    phone: '+46 8 517 700 00',
  },
  {
    id: 'ml4',
    name: 'Dr. Mikko Järvinen',
    lang: 'fi',
    fields: [
      ['Erikoisala', 'Sisätaudit; Céline Lefèvre Clinic'],
      ['Erityispätevyys', 'Geriatria'],
      ['Sairaala', 'HUS, Helsinki'],
      ['Syntymäaika', '1981-04-02'],
      ['Sukupuoli', 'Mies'],
      ['Yliopisto', 'Helsingin yliopisto (2007)'],
      ['Laillistamispäivä', '15. huhtikuuta 2019'],
    ],
    email: 'mikko.jarvinen@hus.fi',
    phone: '+358 9 4711',
  },
];

export function renderMockMultilingualList(page: number): string {
  const perPage = 2;
  const totalPages = Math.ceil(MULTILINGUAL_DOCTORS.length / perPage);
  const safePage = Math.max(1, Math.min(totalPages, page));
  const slice = MULTILINGUAL_DOCTORS.slice((safePage - 1) * perPage, safePage * perPage);

  const itemsHtml = slice
    .map(
      (d) => `
      <div class="doc-card">
        <h3><a href="/mock-multilingual/profile/${d.id}">${d.name}</a></h3>
        <div>${d.fields[0][0]}: ${d.fields[0][1]}</div>
        <div>${d.fields[2][0]}: ${d.fields[2][1]}</div>
      </div>`
    )
    .join('\n');

  return renderHtmlShell(
    `Mock 4 — Multilingual Directory (Seite ${safePage})`,
    `
    <main>
      <h1>Mock 4: Ärzte- und Fachärzteverzeichnis (Seite ${safePage}/${totalPages})</h1>
      <div class="card-grid">${itemsHtml}</div>
      <div class="pager">
        ${
          safePage < totalPages
            ? `<a href="/mock-multilingual?page=${safePage + 1}">Nächste</a>`
            : `<button disabled>Nächste</button>`
        }
      </div>
    </main>
    `
  );
}

export function renderMockMultilingualProfile(id: string): string {
  const doc = MULTILINGUAL_DOCTORS.find((d) => d.id === id);
  if (!doc) return renderHtmlShell('Nicht gefunden', '<main><h1>Not found</h1></main>');

  const dlItems = doc.fields.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('\n');
  const emailLabel = doc.lang === 'de' ? 'E-Mail-Adresse' : doc.lang === 'fi' ? 'Sähköposti' : 'E-post';
  const phoneLabel = doc.lang === 'fi' ? 'Puhelin' : 'Telefon';

  return renderHtmlShell(
    doc.name,
    `
    <main class="profile-detail">
      <h1>${doc.name}</h1>
      <dl>${dlItems}</dl>
      <div class="row"><div class="col-label">${emailLabel}</div><div><a href="mailto:${doc.email}">${doc.email}</a></div></div>
      <div class="row"><div class="col-label">${phoneLabel}</div><div>${doc.phone}</div></div>
    </main>
    `
  );
}
