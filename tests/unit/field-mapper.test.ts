import { describe, expect, it } from 'vitest';
import { extractCleanText } from '@/lib/dom/traverse';
import { extractDetailAcrossTabs } from '@/lib/extraction/detail-tabs';
import { mapKvPairsToFields } from '@/lib/extraction/field-mapper';
import { extractKeyValuePairs, extractSummaryRowData } from '@/lib/extraction/kv-extractor';
import { buildMergedDoctorRecord } from '@/lib/extraction/merger';
import type { SiteProfile } from '@/lib/types/profile';

function makeDoc(html: string): Document {
  const doc = document.implementation.createHTMLDocument('Extraction Test');
  doc.body.innerHTML = html;
  return doc;
}

describe('KV extraction & multilingual field mapping', () => {
  it('extracts and maps German, French, Italian, and Nordic labels across diverse DOM patterns', () => {
    const doc = makeDoc(`
      <main>
        <h1>Dr. Jürgen Müller</h1>
        <dl>
          <dt>Fachgebiet</dt><dd>Kardiologie</dd>
          <dt>Schwerpunkt</dt><dd>Interventionelle Kardiologie</dd>
          <dt>Standort</dt><dd>Charité Berlin</dd>
          <dt>Geburtsdatum</dt><dd>15. April 1978</dd>
          <dt>Geschlecht</dt><dd>Männlich</dd>
          <dt>Ausbildungsort</dt><dd>Universität Heidelberg (2004)</dd>
          <dt>Zulassungsdatum</dt><dd>2005-09-01</dd>
        </dl>
        <div class="row">
          <div class="col-4">E-Mail</div>
          <div class="col-8"><a href="mailto:j.mueller@charite.de">j.mueller@charite.de</a></div>
        </div>
        <div class="row">
          <div class="col-4">Telefon</div>
          <div class="col-8">+49 30 450 555 12</div>
        </div>
        <div class="row">
          <div class="col-4">Telefax</div>
          <div class="col-8">+49 30 450 555 99</div>
        </div>
        <div class="row">
          <div class="col-4">Registrierungsnummer</div>
          <div class="col-8">DE-998877</div>
        </div>
      </main>
    `);

    const pairs = extractKeyValuePairs(doc);
    const mapped = mapKvPairsToFields({
      pairs,
      fallbackName: 'Dr. Jürgen Müller',
    });

    expect(mapped.core.Name).toBe('Dr. Jürgen Müller');
    expect(mapped.core.Specialty).toBe('Kardiologie');
    expect(mapped.core['Sub-specialty']).toBe('Interventionelle Kardiologie');
    expect(mapped.core.Location).toBe('Charité Berlin');
    expect(mapped.core.DOB).toBe('1978-04-15');
    expect(mapped.core.Sex).toBe('Male');
    expect(mapped.core.Email).toBe('j.mueller@charite.de');
    expect(mapped.core['Phone number']).toBe('+49 30 450 555 12');
    expect(mapped.core['Location of medical degree']).toBe('Universität Heidelberg');
    expect(mapped.core['Date of medical degree']).toBe('2004');
    expect(mapped.core['Date of license']).toBe('2005-09-01');
    expect(mapped.unmappedFields.Telefax).toBe('+49 30 450 555 99');
    expect(mapped.unmappedFields.Registrierungsnummer).toBe('DE-998877');
  });

  it('maps French, Italian, Danish, Norwegian, Swedish, and Finnish labels accurately', () => {
    const cases: Array<{ label: string; value: string; expectedField: keyof typeof mapped.core }> = [
      { label: 'Spécialité', value: 'Pédiatrie', expectedField: 'Specialty' },
      { label: 'Specializzazione', value: 'Neurologia', expectedField: 'Specialty' },
      { label: 'Erikoisala', value: 'Sisätaudit', expectedField: 'Specialty' },
      { label: 'Autorisationsdato', value: '2016-05-20', expectedField: 'Date of license' },
      { label: 'Legitimationsdatum', value: '2017-01-10', expectedField: 'Date of license' },
      { label: 'Laillistamispäivä', value: '15. huhtikuuta 2019', expectedField: 'Date of license' },
      { label: 'Uddannelsessted', value: 'Københavns Universitet', expectedField: 'Location of medical degree' },
      { label: 'Lärosäte', value: 'Karolinska Institutet', expectedField: 'Location of medical degree' },
      { label: 'Sukupuoli', value: 'Nainen', expectedField: 'Sex' },
      { label: 'Kjønn', value: 'Mann', expectedField: 'Sex' },
    ];

    const mapped = mapKvPairsToFields({
      pairs: [],
      fallbackName: 'Test',
    });

    for (const c of cases) {
      const res = mapKvPairsToFields({
        pairs: [{ label: c.label, value: c.value, source: 'table' }],
        fallbackName: 'Dr. Test',
      });
      expect(res.core[c.expectedField]).not.toBe('');
    }
  });

  it('separates icon-only phone and fax rows and handles multi-tab detail extraction', async () => {
    const doc = makeDoc(`
      <div class="mainProfile">
        <h2>Dr. Claire Tremblay</h2>
        <div class="physician-contact">
          <div class="method">
            <div class="icon dashicons dashicons-phone"></div>
            <div class="single-value">416-555-0101</div>
          </div>
          <div class="method">
            <div class="icon dashicons dashicons-printer"></div>
            <div class="single-value">416-555-0199</div>
          </div>
          <div class="method">
            <div class="icon dashicons dashicons-email-alt"></div>
            <div class="single-value"><a href="mailto:ctremblay@hospital.ca">ctremblay@hospital.ca</a></div>
          </div>
        </div>
        <div class="nav">
          <button role="tab" class="active">General</button>
          <button role="tab" id="tab-qual">Qualifications</button>
        </div>
        <div role="tabpanel" id="panel-general">
          <table><tr><th>Specialty</th><td>Family Medicine</td></tr></table>
        </div>
        <div role="tabpanel" id="panel-qual" style="display:none">
          <table>
            <tr><th>Medical School</th><td>McGill University (2011)</td></tr>
            <tr><th>Registration Date</th><td>2013-07-01</td></tr>
          </table>
        </div>
      </div>
    `);

    const tabBtn = doc.getElementById('tab-qual')!;
    tabBtn.addEventListener('click', () => {
      doc.getElementById('panel-qual')!.setAttribute('style', 'display:block');
    });

    const detail = await extractDetailAcrossTabs(doc);
    const merged = buildMergedDoctorRecord({
      recordId: 'r1',
      profileUrl: 'https://example.ca/doc/1',
      sourcePageUrl: 'https://example.ca/search',
      summaryData: { Sex: 'Female', Location: 'Montreal, QC' },
      detail,
    });

    expect(merged.core.Name).toBe('Dr. Claire Tremblay');
    expect(merged.core['Phone number']).toBe('416-555-0101');
    expect(merged.core['Phone number']).not.toContain('416-555-0199');
    expect(merged.unmappedFields.Fax).toBe('416-555-0199');
    expect(merged.core.Email).toBe('ctremblay@hospital.ca');
    expect(merged.core.Sex).toBe('Female');
    expect(merged.core.Location).toBe('Montreal, QC');
    expect(merged.core['Location of medical degree']).toBe('McGill University');
    expect(merged.core['Date of medical degree']).toBe('2011');
    expect(merged.core['Date of license']).toBe('2013-07-01');
    expect(merged.warnings).toEqual([]);
  });

  it('flags missing Specialty/Location as soft warnings and applies Tier 2 overrides', async () => {
    const doc = makeDoc(`
      <div class="custom-detail">
        <span class="custom-name">Dr. Erik Lind</span>
      </div>
    `);
    const profile: SiteProfile = {
      id: 'p1',
      name: 'Test',
      enabled: true,
      hostname: 'example.com',
      pathPattern: '*',
      itemSelector: '.row',
      detailMode: 'auto',
      fieldOverrides: { Name: '.custom-name' },
      updatedAt: '',
    };

    const detail = await extractDetailAcrossTabs(doc, undefined, profile);
    const rec = buildMergedDoctorRecord({
      recordId: 'r2',
      profileUrl: 'https://example.com/1',
      sourcePageUrl: 'https://example.com/search',
      summaryData: {},
      detail,
    });

    expect(rec.core.Name).toBe('Dr. Erik Lind');
    expect(rec.warnings).toEqual(['Specialty', 'Location']);
  });

  it('extracts concise doctor names from noisy list cards and ignores generic trigger labels', () => {
    const doc = makeDoc(`
      <div class="doc-card">
        <h3>Dr. Eleanor Vance <span class="specialty-badge">Cardiology · Chief of Staff</span></h3>
        <div class="role">Senior Attending Physician, University Hospital</div>
        <a class="profile-btn" href="/doc/1">View Profile</a>
      </div>
      <table>
        <thead><tr><th>Name</th><th>Specialty</th></tr></thead>
        <tbody>
          <tr id="noisy-row">
            <td>
              <a href="/doc/2">Dr. Marcus Reid</a>
              <br />
              <span class="subtitle">Internal Medicine • Department Lead</span>
            </td>
            <td>Internal Medicine</td>
          </tr>
        </tbody>
      </table>
      <div class="x-box">
        <span class="x-go">Dr. Helena Vance</span>
        <span> | Rheumatology</span>
      </div>
    `);

    const card = doc.querySelector('.doc-card')!;
    const cardTrigger = card.querySelector('.profile-btn')!;
    const cardRes = extractSummaryRowData(card, [], cardTrigger);
    expect(cardRes.headingName).toBe('Dr. Eleanor Vance');

    const row = doc.getElementById('noisy-row')!;
    const rowRes = extractSummaryRowData(row, ['Name', 'Specialty'], row.querySelector('a'));
    const rowMapped = mapKvPairsToFields({
      pairs: rowRes.pairs,
      fallbackName: rowRes.headingName,
    });
    expect(rowMapped.core.Name).toBe('Dr. Marcus Reid');

    const customBox = doc.querySelector('.x-box')!;
    const boxRes = extractSummaryRowData(customBox, [], customBox.querySelector('.x-go'));
    expect(boxRes.headingName).toBe('Dr. Helena Vance');
  });

  it('strips Material Icons, Material Symbols, custom icon tags, and icon font-family spans from extracted text', () => {
    const doc = makeDoc(`
      <div class="result-item">
        <h5>
          <a href="/directory/search-result/346560/Brosseuk%2CAlbert">
            Brosseuk, Albert Alexander <span class="material-icons">arrow_forward</span>
          </a>
        </h5>
        <div class="extra">
          <span class="material-icons-outlined">verified</span>
          <span class="material-symbols-outlined">clinical_notes</span>
          <mat-icon>chevron_right</mat-icon>
          <span class="material-icons-container">Dr. Valid Name</span>
        </div>
      </div>
    `);

    const link = doc.querySelector('h5 a')!;
    const card = doc.querySelector('.result-item')!;
    expect(extractCleanText(link)).toBe('Brosseuk, Albert Alexander');
    expect(extractSummaryRowData(card, [], link).headingName).toBe('Brosseuk, Albert Alexander');

    const extra = doc.querySelector('.extra')!;
    expect(extractCleanText(extra)).toBe('Dr. Valid Name');
    expect(extractCleanText(extra, true)).toBe('Dr. Valid Name');

    const cardWithCustomIcon = makeDoc(`
      <div class="result-item">
        <h5><a href="/doc/1">Dr. Priya Nair <span class="material-icons-outlined">arrow_forward</span></a></h5>
      </div>
    `);
    const customLink = cardWithCustomIcon.querySelector('a')!;
    expect(
      extractSummaryRowData(cardWithCustomIcon.querySelector('.result-item')!, [], customLink)
        .headingName
    ).toBe('Dr. Priya Nair');

    const wrapper = document.createElement('div');
    wrapper.innerHTML =
      'Dr. Hannah Brooks <span class="custom-glyph" style="font-family: \'Material Icons\', sans-serif">arrow_forward</span>';
    document.body.appendChild(wrapper);
    try {
      expect(extractCleanText(wrapper)).toBe('Dr. Hannah Brooks');
      expect(extractSummaryRowData(wrapper, [], wrapper).headingName).toBe('Dr. Hannah Brooks');
    } finally {
      wrapper.remove();
    }
  });

  it('extracts CPSBC Education and degree + guarded Practice type fallback while leaving Certification unmapped', async () => {
    const doc = makeDoc(`
      <main class="profile-detail">
        <h1 class="directory-profile--name">Abd El Gawad, Nada</h1>
        <div class="p-4 directory-profile" id="summary">
          <div class="directory-profile__header"><h3>Summary</h3></div>
          <div><label><strong>Gender: </strong></label><span>Female</span></div>
        </div>
        <div class="p-4 directory-profile" id="registration">
          <div class="directory-profile__header"><h3>Licence information</h3></div>
          <div><strong>Licence status: </strong><span>Resigned</span></div>
          <div><strong>Licence class: </strong><span>Former</span></div>
          <div><strong>Practice type: </strong><span>Specialty practice - general surgery</span></div>
          <div><strong>Certification: </strong><span>Royal College of Physicians and Surgeons of Canada</span></div>
        </div>
        <div class="p-4 directory-profile" id="education">
          <div class="directory-profile__header"><h3>Education and degree</h3></div>
          <div class="directory-profile__degree">
            <span></span><span>MD</span><span> - 2014</span><span> - University of Toronto</span>
          </div>
        </div>
      </main>
    `);

    const detail = await extractDetailAcrossTabs(doc);
    const mapped = mapKvPairsToFields({
      pairs: detail.pairs,
      fallbackName: detail.headingName,
    });

    expect(mapped.core.Name).toBe('Abd El Gawad, Nada');
    expect(mapped.core.Sex).toBe('Female');
    expect(mapped.core.Specialty).toBe('Specialty practice - general surgery');
    expect(mapped.core['Location of medical degree']).toBe('University of Toronto');
    expect(mapped.core['Date of medical degree']).toBe('2014');
    expect(mapped.unmappedFields.Certification).toBe(
      'Royal College of Physicians and Surgeons of Canada'
    );

    const mbbsMapped = mapKvPairsToFields({
      pairs: [
        {
          label: 'Education and degree',
          value: 'MB BS - 2001 - University of Leicester',
          source: 'heading',
        },
        {
          label: 'Practice type',
          value: 'Specialty practice - general surgery',
          source: 'strong',
        },
      ],
      fallbackName: 'Adams, Simon Timothy',
    });
    expect(mbbsMapped.core['Location of medical degree']).toBe('University of Leicester');
    expect(mbbsMapped.core['Date of medical degree']).toBe('2001');
    expect(mbbsMapped.core.Specialty).toBe('Specialty practice - general surgery');

    // Non-clinical Practice type values stay in unmappedFields
    for (const nonClinical of ['Group practice', 'Solo', 'Hospital-based']) {
      const res = mapKvPairsToFields({
        pairs: [{ label: 'Practice type', value: nonClinical, source: 'strong' }],
        fallbackName: 'Dr. Test',
      });
      expect(res.core.Specialty).toBe('');
      expect(res.unmappedFields['Practice type']).toBe(nonClinical);
    }

    // Primary Specialty takes precedence over Practice type (even when Specialty appears later)
    const precedenceRes = mapKvPairsToFields({
      pairs: [
        { label: 'Practice type', value: 'Specialty practice - general surgery', source: 'strong' },
        { label: 'Specialty', value: 'Cardiology', source: 'table' },
      ],
      fallbackName: 'Dr. Precedence',
    });
    expect(precedenceRes.core.Specialty).toBe('Cardiology');
    expect(precedenceRes.unmappedFields['Practice type']).toBe(
      'Specialty practice - general surgery'
    );
  });
});
