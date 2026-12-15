import { renderHtmlShell } from '../data';

interface CpsbcMockDoctor {
  id: string;
  slug: string;
  name: string;
  status: string;
  licenceClass: string;
  practiceType: string;
  sex: string;
  location: string;
  degree: string;
  school: string;
  degreeDate: string;
  phone: string;
}

const CPSBC_DOCTORS: CpsbcMockDoctor[] = [
  {
    id: '346560',
    slug: 'Brosseuk,Albert',
    name: 'Brosseuk, Albert Alexander',
    status: 'Professionally inactive',
    licenceClass: 'Retired - life',
    practiceType: 'Specialty practice - cardiology, internal medicine',
    sex: 'Male',
    location: 'Vancouver, BC',
    degree: 'MD',
    school: 'University of British Columbia',
    degreeDate: '1968',
    phone: '604-555-0101',
  },
  {
    id: '346561',
    slug: 'Bonakdar,Hamid',
    name: 'Bonakdar, Hamid Reza',
    status: 'Practising',
    licenceClass: 'Full',
    practiceType: 'General practice',
    sex: 'Male',
    location: 'West Vancouver, BC',
    degree: 'MD',
    school: 'Tehran University of Medical Sciences',
    degreeDate: '2004',
    phone: '604-555-0102',
  },
  {
    id: '346562',
    slug: 'Boone,Robert',
    name: 'Boone, Robert Harvey',
    status: 'Practising',
    licenceClass: 'Full',
    practiceType: 'Specialty practice - internal medicine',
    sex: 'Male',
    location: 'Vancouver, BC',
    degree: 'MD',
    school: 'McGill University',
    degreeDate: '1999',
    phone: '604-555-0103',
  },
  {
    id: '346563',
    slug: 'Brown,Kathryn',
    name: 'Brown, Kathryn Mary',
    status: 'Practising',
    licenceClass: 'Full',
    practiceType: 'Specialty practice - cardiology',
    sex: 'Female',
    location: 'Kelowna, BC',
    degree: 'MB BS',
    school: 'University of Calgary',
    degreeDate: '2007',
    phone: '250-555-0104',
  },
];

export function renderMockCpsbcList(page: number): string {
  const perPage = 2;
  const totalPages = Math.ceil(CPSBC_DOCTORS.length / perPage);
  const safePage = Math.max(1, Math.min(totalPages, page));
  const slice = CPSBC_DOCTORS.slice((safePage - 1) * perPage, safePage * perPage);

  const cardsHtml = slice
    .map(
      (d) => `
      <div class="shadow shadow-hover rounded result-item" style="background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:14px;margin-bottom:12px;">
        <div class="ps-contact__title d-md-flex flex-wrap align-items-start justify-content-between mb-lg-2">
          <div>
            <h5 class="mb-0" style="margin:0;">
              <a href="/mock-cpsbc/search-result/${d.id}/${encodeURIComponent(d.slug)}">
                ${d.name} <span class="material-icons">arrow_forward</span>
              </a>
            </h5>
          </div>
        </div>
        <div class="ps-contact__element mt-2"><strong>Licence status: </strong> ${d.status}</div>
        <div class="ps-contact__element mt-2"><strong>Licence class: </strong> ${d.licenceClass}</div>
        <div class="ps-contact__element mt-2">
          <span class="element-label"><strong>Practice type:</strong></span>
          <span>${d.practiceType}</span>
        </div>
      </div>`
    )
    .join('\n');

  const pageLinksHtml = Array.from({ length: totalPages }, (_, idx) => {
    const p = idx + 1;
    const isActive = p === safePage;
    return `<li class="pager__item${isActive ? ' is-active' : ''}" style="list-style:none;">
      <a href="/mock-cpsbc/search-result?pageNumber=${p}" aria-label="${isActive ? 'Current page' : String(p)}">${p}</a>
    </li>`;
  }).join('\n');

  const nextLinkHtml =
    safePage < totalPages
      ? `<li class="pager__item pager__item--next" style="list-style:none;">
          <a href="/mock-cpsbc/search-result?pageNumber=${safePage + 1}" aria-label="page-next" title="Next page">
            <i aria-hidden="true" class="fas fa-caret-right"></i>
          </a>
        </li>`
      : '';

  return renderHtmlShell(
    `Directory search results | Mock CPSBC (Page ${safePage})`,
    `
    <main>
      <h1>Directory search results (${CPSBC_DOCTORS.length} found)</h1>
      <div class="search-results">
        ${cardsHtml}
      </div>
      <nav class="pager text-uppercase" aria-label="Page navigation">
        <ul class="pager__items js-pager__items" style="display:flex;gap:10px;padding:0;">
          ${pageLinksHtml}
          ${nextLinkHtml}
        </ul>
      </nav>
    </main>
    `
  );
}

export function renderMockCpsbcDetail(id: string): string {
  const doc = CPSBC_DOCTORS.find((d) => d.id === id);
  if (!doc) {
    return renderMockCpsbcRejected();
  }

  return renderHtmlShell(
    `Directory search profile | ${doc.name}`,
    `
    <main class="profile-detail">
      <div>
        <a class="prev-item" href="/mock-cpsbc/search-result">BACK TO SEARCH RESULTS</a>
      </div>
      <h1 class="directory-profile--name">${doc.name}</h1>
      <div class="mb-3">
        <a class="btn btn-outline-primary" href="/mock-cpsbc/profile-pdf/${doc.id}">Save results as PDF</a>
        <span class="material-icons">picture_as_pdf</span>
      </div>
      <div class="block directory-profile--content card mb-4">
        <div class="p-4 directory-profile" id="summary">
          <div class="directory-profile__header"><h3>Summary</h3></div>
          <div><label><strong>Gender: </strong></label><span>${doc.sex}</span></div>
          <div class="row"><div class="col-label">Location</div><div>${doc.location}</div></div>
        </div>
        <div class="p-4 directory-profile" id="registration">
          <div class="directory-profile__header"><h3>Licence information</h3></div>
          <div><strong>Licence status: </strong><span>${doc.status}</span></div>
          <div><strong>Licence class: </strong><span>${doc.licenceClass}</span></div>
          <div><strong>Practice type: </strong><span>${doc.practiceType}</span></div>
          <div><strong>Certification: </strong><span>Royal College of Physicians and Surgeons of Canada</span></div>
        </div>
        <div class="p-4 directory-profile" id="education">
          <div class="directory-profile__header"><h3>Education and degree</h3></div>
          <div class="directory-profile__degree">
            <span></span><span>${doc.degree}</span><span> - ${doc.degreeDate}</span><span> - ${doc.school}</span>
          </div>
        </div>
        <div class="p-4 directory-profile" id="contact">
          <div class="directory-profile__header"><h3>Contact information</h3></div>
          <div class="row"><div class="col-label">Phone</div><div>${doc.phone}</div></div>
        </div>
      </div>
    </main>
    `
  );
}

export function renderMockCpsbcRejected(): string {
  return '<html><head></head><body>No results to display. <a href="/mock-cpsbc/search-result">Search again.</a></body></html>';
}
