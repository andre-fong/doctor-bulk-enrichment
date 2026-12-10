import { renderHtmlShell } from '../data';

const MODAL_DOCTORS = [
  {
    id: 'm1',
    name: 'Dr. Olivia Grant',
    specialty: 'Family Medicine',
    location: 'St. Joseph\'s Health Centre, Toronto',
    phone: '416-555-2001',
    fax: '416-555-2991',
    email: 'ogrant@stjoes.ca',
    school: 'University of Ottawa (2010)',
    licenseDate: '2012-06-15',
  },
  {
    id: 'm2',
    name: 'Dr. Ethan Brooks',
    specialty: 'Emergency Medicine',
    location: 'Vancouver General Hospital',
    phone: '604-555-2002',
    fax: '604-555-2992',
    email: 'ebrooks@vgh.ca',
    school: 'UBC Faculty of Medicine (2009)',
    licenseDate: '2011-07-01',
  },
  {
    id: 'm3',
    name: 'Dr. Sofia Alvarez',
    specialty: 'Endocrinology',
    location: 'Mount Sinai Hospital, Toronto',
    phone: '416-555-2003',
    fax: '416-555-2993',
    email: 'salvarez@sinaihealth.ca',
    school: 'University of Toronto (2014)',
    licenseDate: '2016-07-01',
  },
  {
    id: 'm4',
    name: 'Dr. Noah Cohen',
    specialty: 'Gastroenterology',
    location: 'Jewish General Hospital, Montreal',
    phone: '514-555-2004',
    fax: '514-555-2994',
    email: 'ncohen@jgh.ca',
    school: 'McGill University (2005)',
    licenseDate: '2008-06-01',
  },
];

export function renderMockModalList(page: number): string {
  const perPage = 2;
  const totalPages = Math.ceil(MODAL_DOCTORS.length / perPage);
  const safePage = Math.max(1, Math.min(totalPages, page));
  const slice = MODAL_DOCTORS.slice((safePage - 1) * perPage, safePage * perPage);

  const itemsHtml = slice
    .map(
      (d) => `
      <li class="doc-list-item" style="background:#fff;border:1px solid #cbd5e1;padding:12px;margin-bottom:8px;border-radius:6px;">
        <button type="button" class="open-modal-btn" onclick="openDocModal('${d.id}')" style="font-weight:700;color:#0f766e;background:none;border:0;cursor:pointer;font-size:15px;">
          ${d.name}
        </button>
        <div>Specialty: ${d.specialty}</div>
        <div>Location: ${d.location}</div>
      </li>`
    )
    .join('\n');

  return renderHtmlShell(
    `Mock 2 — UL List + Modal Directory (Page ${safePage})`,
    `
    <main>
      <h1>Mock 2: UL Directory with In-Page Modals (Page ${safePage} of ${totalPages})</h1>
      <ul class="directory-ul" style="list-style:none;padding:0;">
        ${itemsHtml}
      </ul>
      <div class="pager">
        ${
          safePage < totalPages
            ? `<a href="/mock-modal?page=${safePage + 1}" rel="next">Next</a>`
            : `<button disabled>Next</button>`
        }
      </div>

      <div id="modal-root"></div>

      <script>
        const DATA = ${JSON.stringify(MODAL_DOCTORS)};
        function openDocModal(id) {
          const doc = DATA.find(d => d.id === id);
          if (!doc) return;
          const root = document.getElementById('modal-root');
          root.innerHTML = \`
            <div class="modal-backdrop">
              <div role="dialog" aria-modal="true" class="modal show">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <h2>\${doc.name}</h2>
                  <button type="button" class="modal-close" aria-label="Close" onclick="closeDocModal()">×</button>
                </div>
                <dl>
                  <dt>Specialty</dt><dd>\${doc.specialty}</dd>
                  <dt>Location</dt><dd>\${doc.location}</dd>
                  <dt>Medical School</dt><dd>\${doc.school}</dd>
                  <dt>Registration Date</dt><dd>\${doc.licenseDate}</dd>
                </dl>
                <div class="physician-contact">
                  <div class="method">
                    <div class="icon dashicons dashicons-phone"></div>
                    <div class="single-value">\${doc.phone}</div>
                  </div>
                  <div class="method">
                    <div class="icon dashicons dashicons-printer"></div>
                    <div class="single-value">\${doc.fax}</div>
                  </div>
                  <div class="method">
                    <div class="icon dashicons dashicons-email-alt"></div>
                    <div class="single-value"><a href="mailto:\${doc.email}">\${doc.email}</a></div>
                  </div>
                </div>
              </div>
            </div>
          \`;
        }
        function closeDocModal() {
          document.getElementById('modal-root').innerHTML = '';
        }
      </script>
    </main>
    `
  );
}
