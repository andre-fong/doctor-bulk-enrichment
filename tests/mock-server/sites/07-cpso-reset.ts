import { renderHtmlShell } from '../data';

interface CpsoMockDoctor {
  id: string;
  cpsonum: string;
  name: string;
  specialty: string;
  location: string;
  email: string;
  phone: string;
  school: string;
  degreeDate: string;
  licenseDate: string;
}

const CPSO_DOCTORS: CpsoMockDoctor[] = [
  {
    id: 'cpso1',
    cpsonum: '70001',
    name: 'Dr. Clara Henderson',
    specialty: 'Cardiology',
    location: 'Toronto General Hospital, Toronto, ON',
    email: 'chenderson@uhn.example.ca',
    phone: '416-555-7001',
    school: 'University of Toronto',
    degreeDate: '2005',
    licenseDate: '2007-07-01',
  },
  {
    id: 'cpso2',
    cpsonum: '70002',
    name: 'Dr. Benjamin Patel',
    specialty: 'Internal Medicine',
    location: 'Mount Sinai Hospital, Toronto, ON',
    email: 'bpatel@sinai.example.ca',
    phone: '416-555-7002',
    school: 'McMaster University',
    degreeDate: '2008',
    licenseDate: '2010-07-01',
  },
  {
    id: 'cpso3',
    cpsonum: '70003',
    name: 'Dr. Christie Lee',
    specialty: 'Neurology',
    location: 'Sunnybrook Health Sciences Centre, Toronto, ON',
    email: 'clee@sunnybrook.example.ca',
    phone: '416-555-7003',
    school: 'Queen\'s University',
    degreeDate: '2010',
    licenseDate: '2012-07-01',
  },
  {
    id: 'cpso4',
    cpsonum: '70004',
    name: 'Dr. David Okafor',
    specialty: 'Orthopedic Surgery',
    location: 'St. Michael\'s Hospital, Toronto, ON',
    email: 'dokafor@unity.example.ca',
    phone: '416-555-7004',
    school: 'Western University',
    degreeDate: '2009',
    licenseDate: '2011-07-01',
  },
  {
    id: 'cpso5',
    cpsonum: '70005',
    name: 'Dr. Evelyn Park',
    specialty: 'Dermatology',
    location: 'Women\'s College Hospital, Toronto, ON',
    email: 'epark@wch.example.ca',
    phone: '416-555-7005',
    school: 'University of Ottawa',
    degreeDate: '2011',
    licenseDate: '2013-07-01',
  },
  {
    id: 'cpso6',
    cpsonum: '70006',
    name: 'Dr. Farid Haddad',
    specialty: 'Psychiatry',
    location: 'CAMH, Toronto, ON',
    email: 'fhaddad@camh.example.ca',
    phone: '416-555-7006',
    school: 'McGill University',
    degreeDate: '2006',
    licenseDate: '2008-07-01',
  },
  {
    id: 'cpso7',
    cpsonum: '70007',
    name: 'Dr. Hannah Brooks',
    specialty: 'Pediatrics',
    location: 'SickKids Hospital, Toronto, ON',
    email: 'hbrooks@sickkids.example.ca',
    phone: '416-555-7007',
    school: 'University of British Columbia',
    degreeDate: '2012',
    licenseDate: '2014-07-01',
  },
  {
    id: 'cpso8',
    cpsonum: '70008',
    name: 'Dr. Isaac Tremblay',
    specialty: 'Anesthesiology',
    location: 'Toronto Western Hospital, Toronto, ON',
    email: 'itremblay@uhn.example.ca',
    phone: '416-555-7008',
    school: 'Universite de Montreal',
    degreeDate: '2007',
    licenseDate: '2009-07-01',
  },
  {
    id: 'cpso9',
    cpsonum: '70009',
    name: 'Dr. Julia Morales',
    specialty: 'Radiology',
    location: 'North York General Hospital, Toronto, ON',
    email: 'jmorales@nygh.example.ca',
    phone: '416-555-7009',
    school: 'Dalhousie University',
    degreeDate: '2013',
    licenseDate: '2015-07-01',
  },
  {
    id: 'cpso10',
    cpsonum: '70010',
    name: 'Dr. Kevin Singh',
    specialty: 'Ophthalmology',
    location: 'Kensington Eye Institute, Toronto, ON',
    email: 'ksingh@kei.example.ca',
    phone: '416-555-7010',
    school: 'University of Alberta',
    degreeDate: '2014',
    licenseDate: '2016-07-01',
  },
];

export function renderMockCpsoList(options: {
  noNumeric?: boolean;
  totalPages?: number;
  loadDelayMs?: number;
  pageDelayMs?: number;
}): string {
  const perPage = 2;
  const maxPages = Math.min(5, Math.max(1, options.totalPages ?? 5));
  const docs = CPSO_DOCTORS.slice(0, maxPages * perPage);
  const noNumeric = Boolean(options.noNumeric);
  const loadDelayMs = options.loadDelayMs ?? 800;
  const pageDelayMs = options.pageDelayMs ?? 500;

  return renderHtmlShell(
    'Mock 7 — CPSO-Style Async Resetting DataTables Directory',
    `
    <main id="content" class="search-results">
      <h1>Mock 7: CPSO-Style Same-Tab Detail + Reset-to-Page-1 + Async Spinners</h1>
      <div class="desktop-view">
        ${noNumeric ? '' : '<div id="page-status" class="dataTables_info"></div>'}
        <div id="loadingSpinnerDesktop" style="display: block; text-align: center; margin-top: 20px;">
          <div class="spinner-border text-primary" role="status">Loading...</div>
        </div>
        <div id="physicianTable_wrapper" class="dataTables_wrapper no-footer">
          <table id="physicianTable" class="table dataTable no-footer">
            <thead>
              <tr>
                <th>Physician Name</th>
                <th>CPSO #</th>
                <th>Specialty</th>
                <th>Location</th>
              </tr>
            </thead>
            <tbody></tbody>
          </table>
          <div id="physicianTable_paginate" class="dataTables_paginate paging_simple_numbers">
            <div class="custom-pagination-container"></div>
          </div>
        </div>
      </div>
    </main>
    <script>
      const DOCS = ${JSON.stringify(docs)};
      const PER_PAGE = ${perPage};
      const TOTAL_PAGES = ${maxPages};
      const NO_NUMERIC = ${JSON.stringify(noNumeric)};
      const LOAD_DELAY_MS = ${loadDelayMs};
      const PAGE_DELAY_MS = ${pageDelayMs};

      // Client-side pagination state is ALWAYS reset to page 0 (Page 1) on every page load / history.back()
      let currentPage = 0;

      function showSpinner() {
        const spinner = document.getElementById('loadingSpinnerDesktop');
        spinner.innerHTML = '<div class="spinner-border text-primary" role="status">Loading...</div>';
        spinner.style.display = 'block';
        document.querySelector('#physicianTable tbody').innerHTML = '';
        document.querySelector('.custom-pagination-container').innerHTML = '';
      }

      function hideSpinner() {
        const spinner = document.getElementById('loadingSpinnerDesktop');
        spinner.innerHTML = '';
      }

      function renderPage(pageIdx, delayMs) {
        currentPage = pageIdx;
        showSpinner();
        setTimeout(() => {
          hideSpinner();
          const slice = DOCS.slice(pageIdx * PER_PAGE, (pageIdx + 1) * PER_PAGE);
          const tbody = document.querySelector('#physicianTable tbody');
          tbody.innerHTML = slice.map((d, i) => \`
            <tr class="clickable-row \${i % 2 === 0 ? 'odd' : 'even'}" role="row">
              <td id="physician-name">
                <a href="javascript:///mock-cpso/detail/\${d.id}" data-doc-id="\${d.id}">\${d.name}</a>
              </td>
              <td id="cpso-badge">
                <a href="javascript:///mock-cpso/detail/\${d.id}" data-doc-id="\${d.id}"><span class="cpso-badge">\${d.cpsonum}</span></a>
              </td>
              <td>\${d.specialty}</td>
              <td>\${d.location}</td>
            </tr>
          \`).join('');

          const statusEl = document.getElementById('page-status');
          if (statusEl) {
            statusEl.textContent = 'Showing ' + (pageIdx + 1) + ' of ' + TOTAL_PAGES + ' pages';
          }

          const pager = document.querySelector('.custom-pagination-container');
          let html = '';
          if (!NO_NUMERIC) {
            html += '<span>Page:</span> ';
            if (pageIdx > 0) {
              html += '<a data-page="' + (pageIdx - 1) + '" class="page-select-link">Previous page</a> ';
            }
            for (let p = 0; p < TOTAL_PAGES; p++) {
              const activeCls = p === pageIdx ? 'active ' : '';
              html += '<a href="#" class="' + activeCls + 'page-select-link" data-page="' + p + '">' + (p + 1) + '</a> ';
            }
          }
          if (pageIdx < TOTAL_PAGES - 1) {
            html += '<a data-page="' + (pageIdx + 1) + '" class="page-select-link">Next page</a>';
          }
          pager.innerHTML = html;

          tbody.querySelectorAll('a[data-doc-id]').forEach((a) => {
            a.addEventListener('click', (e) => {
              e.preventDefault();
              const docId = a.getAttribute('data-doc-id');
              // Simulate slow server response (>1.1s) on page 2 first doctor to verify slow same-tab navigation handling
              const slowParam = docId === 'cpso3' ? '?slowMs=1200' : '';
              window.location.href = '/mock-cpso/detail/' + docId + slowParam;
            });
          });

          pager.querySelectorAll('a.page-select-link').forEach((a) => {
            a.addEventListener('click', (e) => {
              e.preventDefault();
              const target = Number(a.getAttribute('data-page'));
              if (!Number.isNaN(target) && target !== currentPage) {
                renderPage(target, PAGE_DELAY_MS);
              }
            });
          });
        }, delayMs);
      }

      // Disable bfcache via unload listener + fresh async render on every load
      window.addEventListener('unload', () => {});
      renderPage(0, LOAD_DELAY_MS);
    </script>
    `
  );
}

export function renderMockCpsoDetail(id: string): string {
  const doc = CPSO_DOCTORS.find((d) => d.id === id);
  if (!doc) return renderHtmlShell('Not Found', '<main><h1>Not Found</h1></main>');

  return renderHtmlShell(
    `CPSO Physician — ${doc.name}`,
    `
    <main class="profile-detail">
      <div>
        <a id="backToSearchResults" href="javascript:void(0);" class="link-text text-only no-underline desktop-link" onclick="window.history.back();">Back to Search Results</a>
      </div>
      <h1>${doc.name}</h1>
      <div class="row"><div class="col-label">CPSO #</div><div>${doc.cpsonum}</div></div>
      <div class="row"><div class="col-label">Specialty</div><div><strong>${doc.specialty}</strong></div></div>
      <div class="row"><div class="col-label">Practice Location</div><div>${doc.location}</div></div>
      <div class="row"><div class="col-label">Email</div><div>${doc.email}</div></div>
      <div class="row"><div class="col-label">Phone</div><div>${doc.phone}</div></div>
      <div class="row"><div class="col-label">Medical School</div><div>${doc.school} (${doc.degreeDate})</div></div>
      <div class="row"><div class="col-label">Date of License</div><div>${doc.licenseDate}</div></div>
    </main>
    `
  );
}
