import { describe, expect, it } from 'vitest';
import { detectSearchResults } from '@/lib/dom/structure-detector';
import type { SiteProfile } from '@/lib/types/profile';

function makeDoc(html: string): Document {
  const doc = document.implementation.createHTMLDocument('Test');
  doc.body.innerHTML = html;
  return doc;
}

describe('detectSearchResults', () => {
  it('detects HTML table rows while excluding thead and inline ASP.NET footer pager rows', () => {
    const doc = makeDoc(`
      <header><nav><a href="/">Home</a><a href="/about">About</a></nav></header>
      <main>
        <table id="gvResults">
          <thead>
            <tr class="tHeader"><th>Name</th><th>Specialty</th><th>Location</th></tr>
          </thead>
          <tbody>
            <tr>
              <td><a href="/profile/1">Dr. Alice Chen, MD</a></td>
              <td>Cardiology</td>
              <td>Toronto, ON</td>
            </tr>
            <tr>
              <td><a href="/profile/2">Dr. Marcus Reid, MD</a></td>
              <td>Internal Medicine</td>
              <td>Ottawa, ON</td>
            </tr>
            <tr>
              <td><a href="/profile/3">Dr. Priya Patel, MD</a></td>
              <td>Pediatrics</td>
              <td>Vancouver, BC</td>
            </tr>
            <tr class="resultsNav">
              <td colspan="3">
                <input type="submit" value="Previous" />
                <select><option selected>1</option><option>2</option></select>
                <input type="submit" value="Next" />
              </td>
            </tr>
          </tbody>
        </table>
      </main>
      <footer><a href="/privacy">Privacy</a><a href="/terms">Terms</a></footer>
    `);

    const res = detectSearchResults(doc);
    expect(res.containerType).toBe('table');
    expect(res.items).toHaveLength(3);
    expect(res.tableHeaders).toEqual(['Name', 'Specialty', 'Location']);
  });

  it('detects <ul> / <ol> list results while ignoring nav bars and filter sidebars', () => {
    const doc = makeDoc(`
      <nav>
        <ul>
          <li><a href="/search">Search</a></li>
          <li><a href="/help">Help</a></li>
          <li><a href="/contact">Contact</a></li>
        </ul>
      </nav>
      <aside class="filter-sidebar">
        <ul>
          <li><label><input type="checkbox" /> Cardiology</label></li>
          <li><label><input type="checkbox" /> Neurology</label></li>
          <li><label><input type="checkbox" /> Surgery</label></li>
        </ul>
      </aside>
      <main>
        <ul class="doctor-results">
          <li>
            <h3><a href="/doc/10">Dr. Hannah Lindqvist</a></h3>
            <span>Specialty: Neurology</span>
            <span>Stockholm</span>
          </li>
          <li>
            <h3><a href="/doc/11">Dr. Lukas Weber</a></h3>
            <span>Specialty: Orthopedics</span>
            <span>Berlin</span>
          </li>
        </ul>
      </main>
    `);

    const res = detectSearchResults(doc);
    expect(res.containerType).toBe('list');
    expect(res.items).toHaveLength(2);
    expect(res.items[0].textContent).toContain('Hannah Lindqvist');
  });

  it('detects repeating <div> card grids on noisy pages', () => {
    const doc = makeDoc(`
      <header class="site-header"><div class="links"><a>Login</a><a>FAQ</a><a>Support</a></div></header>
      <div class="container">
        <div class="physician-grid">
          <div class="physician-card">
            <a class="physician-tile-link" href="/md/1">Dr. Jean-Luc Picard, MD</a>
            <div class="meta">Specialty: Oncology</div>
            <div class="city">Montreal, QC</div>
          </div>
          <div class="physician-card">
            <a class="physician-tile-link" href="/md/2">Dr. Marie Tremblay, MD</a>
            <div class="meta">Specialty: Family Medicine</div>
            <div class="city">Quebec City, QC</div>
          </div>
          <div class="physician-card">
            <a class="physician-tile-link" href="/md/3">Dr. David Kim, MD</a>
            <div class="meta">Specialty: Dermatology</div>
            <div class="city">Calgary, AB</div>
          </div>
        </div>
      </div>
    `);

    const res = detectSearchResults(doc);
    expect(res.containerType).toBe('cards');
    expect(res.items).toHaveLength(3);
  });

  it('detects <dl> directory listings without confusing single-profile field <dl>s', () => {
    const doc = makeDoc(`
      <dl class="directory-list">
        <dt><a href="/d/1">Dr. Sofia Rossi</a></dt>
        <dd>Specializzazione: Cardiologia — Milano</dd>
        <dt><a href="/d/2">Dr. Marco Bianchi</a></dt>
        <dd>Specializzazione: Pediatria — Roma</dd>
      </dl>
    `);

    const res = detectSearchResults(doc);
    expect(res.containerType).toBe('dl');
    expect(res.items).toHaveLength(2);

    const profileDoc = makeDoc(`
      <h1>Dr. Sofia Rossi</h1>
      <dl class="profile-fields">
        <dt>Specialty</dt><dd>Cardiology</dd>
        <dt>Location</dt><dd>Milan</dd>
        <dt>Email</dt><dd>sofia@example.it</dd>
      </dl>
    `);
    const singleRes = detectSearchResults(profileDoc);
    expect(singleRes.containerType).not.toBe('dl');
  });

  it('detects ARIA role="table" and role="list" structures', () => {
    const ariaTableDoc = makeDoc(`
      <div role="table">
        <div role="row">
          <span role="columnheader">Physician</span>
          <span role="columnheader">Discipline</span>
        </div>
        <div role="row">
          <span role="cell"><a href="/p/1">Dr. Emma Watson, MD</a></span>
          <span role="cell">Psychiatry</span>
        </div>
        <div role="row">
          <span role="cell"><a href="/p/2">Dr. Liam O'Connor, MD</a></span>
          <span role="cell">Radiology</span>
        </div>
      </div>
    `);
    const tableRes = detectSearchResults(ariaTableDoc);
    expect(tableRes.containerType).toBe('aria');
    expect(tableRes.items).toHaveLength(2);

    const ariaListDoc = makeDoc(`
      <div role="list">
        <div role="listitem"><button>Dr. Anna Berg, MD</button> — Oslo</div>
        <div role="listitem"><button>Dr. Erik Solberg, MD</button> — Bergen</div>
      </div>
    `);
    const listRes = detectSearchResults(ariaListDoc);
    expect(listRes.containerType).toBe('aria');
    expect(listRes.items).toHaveLength(2);
  });

  it('detects repeating cards inside open Shadow DOM', () => {
    const doc = makeDoc(`<div id="host"></div>`);
    const host = doc.getElementById('host')!;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <div class="shadow-results">
        <article class="doc-card"><a href="/s/1">Dr. Henrik Olsen, MD</a><span>Cardiology</span></article>
        <article class="doc-card"><a href="/s/2">Dr. Freja Nielsen, MD</a><span>Oncology</span></article>
      </div>
    `;

    const res = detectSearchResults(doc);
    expect(res.containerType).toBe('cards');
    expect(res.items).toHaveLength(2);
  });

  it('honors Tier 2 SiteProfile itemSelector override', () => {
    const doc = makeDoc(`
      <div class="custom-wrap">
        <span class="custom-doc">Row 1</span>
        <span class="custom-doc">Row 2</span>
      </div>
    `);
    const profile: SiteProfile = {
      id: 'p1',
      name: 'Custom',
      enabled: true,
      hostname: 'example.com',
      pathPattern: '*',
      itemSelector: '.custom-doc',
      detailMode: 'auto',
      fieldOverrides: {},
      updatedAt: '',
    };

    const res = detectSearchResults(doc, profile);
    expect(res.usedProfile).toBe(true);
    expect(res.containerType).toBe('profile');
    expect(res.items).toHaveLength(2);
  });
});
