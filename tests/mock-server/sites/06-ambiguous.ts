import { renderHtmlShell } from '../data';

const AMBIGUOUS_ITEMS = [
  {
    id: 'a1',
    name: 'Dr. Helena Vance',
    specialty: 'Rheumatology',
    location: 'Zurich University Hospital',
    email: 'hvance@usz.ch',
  },
  {
    id: 'a2',
    name: 'Dr. Jonas Bergstrom',
    specialty: 'Endocrinology',
    location: 'Uppsala University Hospital',
    email: 'jbergstrom@uu.se',
  },
  {
    id: 'a3',
    name: 'Dr. Chiara Conti',
    specialty: 'Hematology',
    location: 'Ospedale San Raffaele, Milano',
    email: 'cconti@hsr.it',
  },
];

export function renderMockAmbiguousList(page: number): string {
  const perPage = 2;
  const totalPages = 2;
  const safePage = Math.max(1, Math.min(totalPages, page));
  const slice = AMBIGUOUS_ITEMS.slice((safePage - 1) * perPage, safePage * perPage);

  const boxesHtml = slice
    .map(
      (d) => `
      <div class="x-box" style="padding:10px;border:1px solid #94a3b8;margin:6px 0;background:#fff;">
        <span class="x-go" data-href="/mock-ambiguous/doc/${d.id}" onclick="location.href='/mock-ambiguous/doc/${d.id}'" style="cursor:pointer;font-weight:700;color:#0f766e;">${d.name}</span>
        <span> | ${d.specialty}</span>
      </div>`
    )
    .join('\n');

  return renderHtmlShell(
    `Mock 6 — Ambiguous Custom Markup (Page ${safePage})`,
    `
    <div style="display:flex;gap:20px;">
      <div style="width:220px;">
        <div class="side-link"><a href="/mock-ambiguous?cat=1">Dr. Featured A</a></div>
        <div class="side-link"><a href="/mock-ambiguous?cat=2">Dr. Featured B</a></div>
        <div class="side-link"><a href="/mock-ambiguous?cat=3">Dr. Featured C</a></div>
      </div>
      <div style="flex:1;">
        <h1>Mock 6: Custom Ambiguous Directory (Page ${safePage})</h1>
        <div class="x-wrap">${boxesHtml}</div>
        <div style="margin-top:12px;">
          ${
            safePage < totalPages
              ? `<a href="/mock-ambiguous?p=${safePage + 1}" class="x-fwd">Forward >></a>`
              : ''
          }
        </div>
      </div>
    </div>
    `
  );
}

export function renderMockAmbiguousDoc(id: string): string {
  const doc = AMBIGUOUS_ITEMS.find((d) => d.id === id);
  if (!doc) return renderHtmlShell('Not Found', '<main><h1>Not found</h1></main>');
  return renderHtmlShell(
    doc.name,
    `
    <main class="profile-detail">
      <h1>${doc.name}</h1>
      <div class="row"><div class="col-label">Specialty</div><div>${doc.specialty}</div></div>
      <div class="row"><div class="col-label">Location</div><div>${doc.location}</div></div>
      <div class="row"><div class="col-label">Email</div><div>${doc.email}</div></div>
    </main>
    `
  );
}
