import { renderHtmlShell } from '../data';

const POSTBACK_DOCTORS = [
  {
    id: 'pb1',
    name: 'Dr. Victor Sterling',
    specialty: 'Surgery',
    location: 'Penn Medicine, Philadelphia',
    email: 'vsterling@penn.example.edu',
    phone: '215-555-0301',
    school: 'University of Pennsylvania (2003)',
    licenseDate: '2005-06-01',
  },
  {
    id: 'pb2',
    name: 'Dr. Amanda Nguyen',
    specialty: 'Oncology',
    location: 'UPMC, Pittsburgh',
    email: 'anguyen@upmc.example.edu',
    phone: '412-555-0302',
    school: 'University of Pittsburgh (2010)',
    licenseDate: '2012-07-01',
  },
  {
    id: 'pb3',
    name: 'Dr. Samuel Carter',
    specialty: 'Pulmonology',
    location: 'Geisinger Medical Center, Danville',
    email: 'scarter@geisinger.example.edu',
    phone: '570-555-0303',
    school: 'Temple University (2008)',
    licenseDate: '2010-07-01',
  },
  {
    id: 'pb4',
    name: 'Dr. Rachel Foster',
    specialty: 'Urology',
    location: 'Thomas Jefferson Hospital, Philadelphia',
    email: 'rfoster@jefferson.example.edu',
    phone: '215-555-0304',
    school: 'Thomas Jefferson University (2011)',
    licenseDate: '2013-07-01',
  },
];

export function renderMockPostbackList(page: number, captchaOnPage?: number): string {
  const perPage = 2;
  const totalPages = Math.ceil(POSTBACK_DOCTORS.length / perPage);
  const safePage = Math.max(1, Math.min(totalPages, page));
  const slice = POSTBACK_DOCTORS.slice((safePage - 1) * perPage, safePage * perPage);
  const showCaptcha = captchaOnPage === safePage;

  const rowsHtml = slice
    .map(
      (d) => `
      <tr>
        <td><a href="" onclick="event.preventDefault(); window.open('/mock-postback/detail/${d.id}', '_blank');">${d.name}</a></td>
        <td>${d.specialty}</td>
        <td>${d.location}</td>
      </tr>`
    )
    .join('\n');

  const querySuffix = captchaOnPage ? `?captchaOnPage=${captchaOnPage}` : '';

  const tableHtml = `
    <div id="results-area" style="${showCaptcha ? 'display:none' : 'display:block'}">
      <table>
        <thead><tr><th>Full Name</th><th>License Type</th><th>Address</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <form method="POST" action="/mock-postback${querySuffix}" class="pager">
        <input type="hidden" name="__VIEWSTATE" value="mock-state-${safePage}" />
        <input type="hidden" name="page" value="${safePage + 1}" />
        <span>Page ${safePage} of ${totalPages}</span>
        ${
          safePage < totalPages
            ? '<input type="submit" value="Next" />'
            : '<input type="submit" value="Next" disabled />'
        }
      </form>
    </div>
  `;

  const captchaHtml = showCaptcha
    ? `
    <div id="captcha-box" data-captcha-block="true" style="padding:16px;background:#fef2f2;border:2px solid #ef4444;border-radius:8px;margin-bottom:16px;">
      <h2>Security Verification Required</h2>
      <p>Please verify you are human to view page ${safePage} results.</p>
      <button type="button" id="solve-captcha-btn" onclick="solveCaptcha()">Verify Human (Solve CAPTCHA)</button>
    </div>
    <script>
      function solveCaptcha() {
        document.getElementById('captcha-box').remove();
        document.getElementById('results-area').style.display = 'block';
      }
    </script>
    `
    : '';

  return renderHtmlShell(
    `Mock 5 — Postback + JS Spawned Tab (Page ${safePage})`,
    `
    <main>
      <h1>Mock 5: Form Postback & JS New Tab Directory (Page ${safePage} of ${totalPages})</h1>
      ${captchaHtml}
      ${tableHtml}
    </main>
    `
  );
}

export function renderMockPostbackDetail(id: string): string {
  const doc = POSTBACK_DOCTORS.find((d) => d.id === id);
  if (!doc) return renderHtmlShell('Not Found', '<main><h1>Not found</h1></main>');

  return renderHtmlShell(
    `Detail — ${doc.name}`,
    `
    <main class="profile-detail">
      <h1>${doc.name}</h1>
      <div class="row"><div class="col-label">Specialty</div><div><strong>${doc.specialty}</strong></div></div>
      <div class="row"><div class="col-label">Practice Location</div><div>${doc.location}</div></div>
      <div class="row"><div class="col-label">Email</div><div>${doc.email}</div></div>
      <div class="row"><div class="col-label">Phone number</div><div>${doc.phone}</div></div>
      <div class="row"><div class="col-label">Medical School</div><div>${doc.school}</div></div>
      <div class="row"><div class="col-label">Original Issue Date</div><div>${doc.licenseDate}</div></div>
    </main>
    `
  );
}
