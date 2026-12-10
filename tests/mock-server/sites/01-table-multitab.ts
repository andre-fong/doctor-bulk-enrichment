import { renderHtmlShell } from '../data';

interface TableDoctor {
  id: string;
  name: string;
  specialty: string;
  subSpecialty: string;
  location: string;
  sex: string;
  dob: string;
  email: string;
  phone: string;
  school: string;
  degreeDate: string;
  licenseDate: string;
  licenseNo: string;
}

const DOCTORS: TableDoctor[] = [
  {
    id: '101',
    name: 'Dr. Alice Chen',
    specialty: 'Cardiology',
    subSpecialty: 'Echocardiography',
    location: 'Toronto General Hospital, Toronto',
    sex: 'Female',
    dob: '1979-03-14',
    email: 'achen@tgh.ca',
    phone: '416-555-0101',
    school: 'University of Toronto',
    degreeDate: '2006',
    licenseDate: '2008-07-01',
    licenseNo: 'CPSO-10101',
  },
  {
    id: '102',
    name: 'Dr. Marcus Reid',
    specialty: 'Internal Medicine',
    subSpecialty: 'Critical Care',
    location: 'Ottawa Hospital, Ottawa',
    sex: 'Male',
    dob: '1975-11-22',
    email: 'mreid@ottawa.ca',
    phone: '613-555-0102',
    school: 'McGill University',
    degreeDate: '2002',
    licenseDate: '2004-06-15',
    licenseNo: 'CPSO-10202',
  },
  {
    id: '103',
    name: 'Dr. Priya Patel',
    specialty: 'Pediatrics',
    subSpecialty: 'Neonatology',
    location: 'SickKids, Toronto',
    sex: 'Female',
    dob: '1984-08-05',
    email: 'ppatel@sickkids.ca',
    phone: '416-555-0103',
    school: 'University of British Columbia',
    degreeDate: '2011',
    licenseDate: '2013-07-01',
    licenseNo: 'CPSO-10303',
  },
  {
    id: '104',
    name: 'Dr. Jean-Luc Moreau',
    specialty: 'Neurology',
    subSpecialty: 'Stroke Medicine',
    location: 'CHUM, Montreal',
    sex: 'Male',
    dob: '1981-01-30',
    email: 'jlmoreau@chum.qc.ca',
    phone: '514-555-0104',
    school: 'Université de Montréal',
    degreeDate: '2008',
    licenseDate: '2010-08-01',
    licenseNo: 'CMQ-10404',
  },
  {
    id: '105',
    name: 'Dr. Sarah Jenkins',
    specialty: 'Orthopedic Surgery',
    subSpecialty: 'Sports Medicine',
    location: 'Sunnybrook, Toronto',
    sex: 'Female',
    dob: '1980-05-19',
    email: 'sjenkins@sunnybrook.ca',
    phone: '416-555-0105',
    school: 'Queen\'s University',
    degreeDate: '2007',
    licenseDate: '2012-07-01',
    licenseNo: 'CPSO-10505',
  },
  {
    id: '106',
    name: 'Dr. Daniel Park',
    specialty: 'Psychiatry',
    subSpecialty: 'Child Psychiatry',
    location: 'CAMH, Toronto',
    sex: 'Male',
    dob: '1986-09-12',
    email: 'dpark@camh.ca',
    phone: '416-555-0106',
    school: 'McMaster University',
    degreeDate: '2013',
    licenseDate: '2015-07-01',
    licenseNo: 'CPSO-10606',
  },
  {
    id: '107',
    name: 'Dr. Nora Al-Mansoor',
    specialty: 'Dermatology',
    subSpecialty: 'Mohs Surgery',
    location: 'Women\'s College Hospital, Toronto',
    sex: 'Female',
    dob: '1983-12-04',
    email: 'nalmansoor@wch.ca',
    phone: '416-555-0107',
    school: 'Western University',
    degreeDate: '2010',
    licenseDate: '2014-07-01',
    licenseNo: 'CPSO-10707',
  },
  {
    id: '108',
    name: 'Dr. Liam O\'Brien',
    specialty: 'Oncology',
    subSpecialty: 'Hematologic Malignancies',
    location: 'Princess Margaret, Toronto',
    sex: 'Male',
    dob: '1977-07-07',
    email: 'lobrien@uhn.ca',
    phone: '416-555-0108',
    school: 'Dalhousie University',
    degreeDate: '2004',
    licenseDate: '2009-07-01',
    licenseNo: 'CPSO-10808',
  },
  {
    id: '109',
    name: 'Dr. Mei-Ling Zhou',
    specialty: 'Anesthesiology',
    subSpecialty: 'Cardiac Anesthesia',
    location: 'St. Michael\'s Hospital, Toronto',
    sex: 'Female',
    dob: '1985-04-21',
    email: 'mzhou@unityhealth.to',
    phone: '416-555-0109',
    school: 'University of Alberta',
    degreeDate: '2012',
    licenseDate: '2016-07-01',
    licenseNo: 'CPSO-10909',
  },
];

export function renderMockTableList(page: number): string {
  const perPage = 3;
  const totalPages = Math.ceil(DOCTORS.length / perPage);
  const safePage = Math.max(1, Math.min(totalPages, page));
  const slice = DOCTORS.slice((safePage - 1) * perPage, safePage * perPage);

  const rowsHtml = slice
    .map(
      (d) => `
      <tr>
        <td><a href="/mock-table/profile/${d.id}">${d.name}</a></td>
        <td>${d.specialty}</td>
        <td>${d.location}</td>
        <td>${d.sex}</td>
      </tr>`
    )
    .join('\n');

  const nextDisabled = safePage >= totalPages ? 'disabled' : '';
  const prevDisabled = safePage <= 1 ? 'disabled' : '';

  return renderHtmlShell(
    `Mock 1 — Table Directory (Page ${safePage})`,
    `
    <main>
      <h1>Mock 1: Paginated Table Directory (Page ${safePage} of ${totalPages})</h1>
      <table id="gvResults">
        <thead>
          <tr class="tHeader">
            <th>Name</th>
            <th>Specialty</th>
            <th>Location</th>
            <th>Sex</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <tr class="resultsNav">
            <td colspan="4">
              <form method="GET" action="/mock-table" style="display:flex;gap:12px;align-items:center;">
                <a href="/mock-table?page=${Math.max(1, safePage - 1)}" class="${prevDisabled ? 'disabled' : ''}" ${prevDisabled ? 'aria-disabled="true"' : ''}>Previous</a>
                <span>Page ${safePage} of ${totalPages}</span>
                ${
                  safePage < totalPages
                    ? `<input type="hidden" name="page" value="${safePage + 1}" /><input type="submit" value="Next" />`
                    : `<input type="submit" value="Next" disabled />`
                }
              </form>
            </td>
          </tr>
        </tbody>
      </table>
    </main>
    `
  );
}

export function renderMockTableProfile(id: string): string {
  const doc = DOCTORS.find((d) => d.id === id);
  if (!doc) return renderHtmlShell('Not Found', '<main><h1>Profile Not Found</h1></main>');

  return renderHtmlShell(
    `Profile — ${doc.name}`,
    `
    <main class="mainProfile">
      <div class="tabHeader">
        <h1>${doc.name}</h1>
      </div>
      <div class="tab-bar">
        <button type="button" class="tab-btn active" role="tab" aria-selected="true" onclick="showTab('tab1', this)">General</button>
        <button type="button" class="tab-btn" role="tab" aria-selected="false" onclick="showTab('tab2', this)">Qualifications</button>
        <button type="button" id="reg-tab-btn" class="tab-btn" role="tab" aria-selected="false" onclick="loadRegTab(this)">Registration</button>
      </div>

      <div id="tab1" role="tabpanel" class="tabContent current">
        <table>
          <tr><th>Specialty</th><td>${doc.specialty}</td></tr>
          <tr><th>Sub-specialty</th><td>${doc.subSpecialty}</td></tr>
          <tr><th>Practice Location</th><td>${doc.location}</td></tr>
          <tr><th>Date of Birth</th><td>${doc.dob}</td></tr>
          <tr><th>Phone</th><td>${doc.phone}</td></tr>
          <tr><th>Email</th><td><a href="mailto:${doc.email}">${doc.email}</a></td></tr>
        </table>
      </div>

      <div id="tab2" role="tabpanel" class="tabContent" style="display:none">
        <table>
          <tr><th>Medical School</th><td>${doc.school} (${doc.degreeDate})</td></tr>
        </table>
      </div>

      <div id="tab3" role="tabpanel" class="tabContent" style="display:none"></div>

      <script>
        function showTab(id, btn) {
          document.querySelectorAll('.tabContent').forEach(p => p.style.display = 'none');
          document.querySelectorAll('.tab-btn').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
          document.getElementById(id).style.display = 'block';
          btn.classList.add('active');
          btn.setAttribute('aria-selected', 'true');
        }
        function loadRegTab(btn) {
          showTab('tab3', btn);
          const el = document.getElementById('tab3');
          if (!el.dataset.loaded) {
            el.dataset.loaded = '1';
            el.innerHTML = '<table><tr><th>Registration Date</th><td>${doc.licenseDate}</td></tr><tr><th>License Number</th><td>${doc.licenseNo}</td></tr></table>';
          }
        }
      </script>
    </main>
    `
  );
}
