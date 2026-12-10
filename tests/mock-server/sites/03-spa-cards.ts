import { renderHtmlShell } from '../data';

const SPA_DOCTORS = [
  {
    id: 'spa1',
    name: 'Dr. Liam Vance',
    specialty: 'Radiology',
    subSpecialty: 'Neuroradiology',
    location: 'Mayo Clinic, Rochester',
    dob: '1980-02-14',
    sex: 'Male',
    email: 'lvance@mayo.example.org',
    phone: '507-555-0111',
    school: 'Johns Hopkins University',
    degreeDate: '2006',
    licenseDate: '2008-06-01',
  },
  {
    id: 'spa2',
    name: 'Dr. Chloe Bennett',
    specialty: 'Ophthalmology',
    subSpecialty: 'Retina Surgery',
    location: 'Mass Eye and Ear, Boston',
    dob: '1983-07-22',
    sex: 'Female',
    email: 'cbennett@mee.example.org',
    phone: '617-555-0112',
    school: 'Harvard Medical School',
    degreeDate: '2009',
    licenseDate: '2011-07-15',
  },
  {
    id: 'spa3',
    name: 'Dr. Mateo Silva',
    specialty: 'Nephrology',
    subSpecialty: 'Transplant Nephrology',
    location: 'UCSF Medical Center, San Francisco',
    dob: '1978-10-03',
    sex: 'Male',
    email: 'msilva@ucsf.example.org',
    phone: '415-555-0113',
    school: 'Stanford University',
    degreeDate: '2005',
    licenseDate: '2007-08-01',
  },
  {
    id: 'spa4',
    name: 'Dr. Grace Lin',
    specialty: 'Rheumatology',
    subSpecialty: 'Autoimmune Disease',
    location: 'Cleveland Clinic, Cleveland',
    dob: '1987-01-18',
    sex: 'Female',
    email: 'glin@cleveland.example.org',
    phone: '216-555-0114',
    school: 'University of Michigan',
    degreeDate: '2013',
    licenseDate: '2015-07-01',
  },
];

export function renderMockSpaPage(): string {
  return renderHtmlShell(
    'Mock 3 — Hash-Routed SPA Card Directory',
    `
    <main id="app"></main>
    <script>
      const DOCS = ${JSON.stringify(SPA_DOCTORS)};
      let visibleCount = 2;

      function renderSearch() {
        const app = document.getElementById('app');
        const slice = DOCS.slice(0, visibleCount);
        const cards = slice.map(d => \`
          <div class="doc-card">
            <h3><a href="#/profile/\${d.id}">\${d.name}</a></h3>
            <div>Specialty: \${d.specialty}</div>
            <div>Location: \${d.location}</div>
          </div>
        \`).join('');
        const loadMoreBtn = visibleCount < DOCS.length
          ? '<div class="pager"><button type="button" onclick="loadMore()">Load More</button></div>'
          : '<div class="pager"><button type="button" disabled>Load More</button></div>';
        app.innerHTML = \`
          <h1>Mock 3: Hash-Routed SPA Cards</h1>
          <div class="card-grid">\${cards}</div>
          \${loadMoreBtn}
        \`;
      }

      function renderProfile(id) {
        const app = document.getElementById('app');
        app.innerHTML = '<div class="loading active">Loading profile...</div>';
        setTimeout(() => {
          const d = DOCS.find(x => x.id === id);
          if (!d) { app.innerHTML = '<p>Not found</p>'; return; }
          app.innerHTML = \`
            <div class="profile-detail">
              <button type="button" onclick="location.hash='#/search'">Back to Results</button>
              <h1>\${d.name}</h1>
              <div class="row"><div class="col-label">Specialty</div><div>\${d.specialty}</div></div>
              <div class="row"><div class="col-label">Sub-specialty</div><div>\${d.subSpecialty}</div></div>
              <div class="row"><div class="col-label">Location</div><div>\${d.location}</div></div>
              <div class="row"><div class="col-label">DOB</div><div>\${d.dob}</div></div>
              <div class="row"><div class="col-label">Sex</div><div>\${d.sex}</div></div>
              <div class="row"><div class="col-label">Email</div><div>\${d.email}</div></div>
              <div class="row"><div class="col-label">Phone</div><div>\${d.phone}</div></div>
              <div class="row"><div class="col-label">Medical School</div><div>\${d.school} (\${d.degreeDate})</div></div>
              <div class="row"><div class="col-label">Date of License</div><div>\${d.licenseDate}</div></div>
            </div>
          \`;
        }, 120);
      }

      window.loadMore = function() {
        visibleCount = DOCS.length;
        renderSearch();
      };

      function route() {
        const h = location.hash || '#/search';
        if (h.startsWith('#/profile/')) {
          renderProfile(h.replace('#/profile/', ''));
        } else {
          renderSearch();
        }
      }

      window.addEventListener('hashchange', route);
      if (!location.hash) location.hash = '#/search';
      else route();
    </script>
    `
  );
}
