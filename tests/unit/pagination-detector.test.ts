import { describe, expect, it } from 'vitest';
import {
  detectCurrentPageNumber,
  detectPaginationControl,
  detectTotalPages,
  findPageNumberControl,
} from '@/lib/dom/pagination-detector';
import type { SiteProfile } from '@/lib/types/profile';

function makeDoc(html: string, url = 'https://example.org/search?paged=1'): Document {
  const doc = document.implementation.createHTMLDocument('Pagination Test');
  doc.body.innerHTML = html;
  try {
    Object.defineProperty(doc, 'location', {
      value: new URL(url),
      configurable: true,
    });
  } catch {
    // ignore if readonly in some environments
  }
  return doc;
}

describe('detectPaginationControl', () => {
  it('detects rel="next" links first', () => {
    const doc = makeDoc(`
      <div class="pager">
        <a href="/p/1">1</a>
        <a href="/p/2" rel="next">Forward</a>
      </div>
    `);
    const res = detectPaginationControl(doc);
    expect(res?.kind).toBe('rel-next');
    expect(res?.href).toBe('/p/2');
  });

  it('detects multilingual Next buttons across EN, FR, DE, IT, DA, NO, SV, FI', () => {
    const labels = [
      'Next',
      'Suivant',
      'Weiter',
      'Nächste',
      'Successivo',
      'Avanti',
      'Næste',
      'Neste',
      'Nästa',
      'Seuraava',
    ];
    for (const label of labels) {
      const doc = makeDoc(`<div class="pagination"><button type="button">${label}</button></div>`);
      const res = detectPaginationControl(doc);
      expect(res?.kind).toBe('multilingual-next');
      expect(res?.label).toBe(label);
    }
  });

  it('detects directional symbols inside pagination containers and ignores disabled controls', () => {
    const doc = makeDoc(`
      <nav aria-label="Pagination" class="pagination">
        <a href="?page=1">1</a>
        <a href="?page=2">›</a>
      </nav>
    `);
    const res = detectPaginationControl(doc);
    expect(res?.kind).toBe('multilingual-next');

    const disabledDoc = makeDoc(`
      <div class="pagination">
        <button disabled>Next</button>
        <a aria-disabled="true" class="disabled" href="#">Suivant</a>
      </div>
    `);
    expect(detectPaginationControl(disabledDoc)).toBeNull();
  });

  it('detects ASP.NET submit buttons and falls back to two-tier server-batch controls', () => {
    const aspDoc = makeDoc(`
      <table><tr class="resultsNav"><td>
        <input type="submit" value="Previous" disabled />
        <input type="submit" value="Next" />
      </td></tr></table>
    `);
    const aspRes = detectPaginationControl(aspDoc);
    expect(aspRes?.kind).toBe('multilingual-next');
    expect(aspRes?.label).toBe('Next');

    const twoTierDoc = makeDoc(`
      <div class="panel-heading">
        <button>Search previous records</button>
        <button>Search next records</button>
      </div>
      <div class="dataTables_paginate">
        <a class="paginate_button next disabled">Next</a>
      </div>
    `);
    const twoTierRes = detectPaginationControl(twoTierDoc);
    expect(twoTierRes?.kind).toBe('server-batch');
    expect(twoTierRes?.label).toBe('Search next records');
  });

  it('detects active+1 numeric pagination links and Load More buttons', () => {
    const numericDoc = makeDoc(`
      <ul class="pagination">
        <li><a href="?page=1">1</a></li>
        <li class="active"><span class="current">2</span></li>
        <li><a href="?page=3">3</a></li>
      </ul>
    `);
    const numRes = detectPaginationControl(numericDoc);
    expect(numRes?.kind).toBe('numeric');
    expect(numRes?.label).toBe('Page 3');

    const loadMoreDoc = makeDoc(`
      <div class="results-footer">
        <button type="button">Mehr laden</button>
      </div>
    `);
    const lmRes = detectPaginationControl(loadMoreDoc);
    expect(lmRes?.kind).toBe('load-more');
  });

  it('detects CPSO-style DataTables custom pagination, active page number, and direct numeric page jumps', () => {
    const cpsoPage1 = makeDoc(
      `
      <div class="results-count">Showing 1 of 6 pages</div>
      <div id="physicianTable_paginate" class="dataTables_paginate paging_simple_numbers">
        <div class="custom-pagination-container">
          <span>Page:</span>
          <a href="#" class="active page-select-link" data-page="0">1</a>
          <a href="#" class=" page-select-link" data-page="1">2</a>
          <a href="#" class=" page-select-link" data-page="2">3</a>
          <a href="#" class=" page-select-link" data-page="3">4</a>
          <a href="#" class=" page-select-link" data-page="4">5</a>
          <a href="#" class=" page-select-link" data-page="5">6</a>
          <a data-page="1" class="page-select-link">Next page</a>
        </div>
      </div>
      `,
      'https://register.cpso.on.ca/Search-Results/'
    );

    const nextCtrl = detectPaginationControl(cpsoPage1);
    expect(nextCtrl?.kind).toBe('multilingual-next');
    expect(nextCtrl?.label).toBe('Next page');
    expect(detectCurrentPageNumber(cpsoPage1)).toBe(1);

    const jump2 = findPageNumberControl(cpsoPage1, 2);
    expect(jump2?.kind).toBe('numeric-link');
    expect(jump2?.exact).toBe(true);
    expect(jump2?.element.getAttribute('data-page')).toBe('1');

    const jump5 = findPageNumberControl(cpsoPage1, 5);
    expect(jump5?.kind).toBe('numeric-link');
    expect(jump5?.exact).toBe(true);
    expect(jump5?.element.getAttribute('data-page')).toBe('4');

    const cpsoLastPage = makeDoc(
      `
      <div id="physicianTable_paginate" class="dataTables_paginate paging_simple_numbers">
        <div class="custom-pagination-container">
          <span>Page:</span>
          <a data-page="4" class="page-select-link">Previous page</a>
          <a href="#" class=" page-select-link" data-page="0">1</a>
          <a href="#" class="active page-select-link" data-page="5">6</a>
        </div>
      </div>
      `,
      'https://register.cpso.on.ca/Search-Results/'
    );
    expect(detectCurrentPageNumber(cpsoLastPage)).toBe(6);
    expect(detectPaginationControl(cpsoLastPage)).toBeNull();
  });

  it('supports select-based pagination, intermediate numeric leaps, and Showing X of Y pages text', () => {
    const mobileSelectDoc = makeDoc(
      `
      <div id="pagination-controls">
        <select id="page-select">
          <option value="0" selected>Page 1</option>
          <option value="1">Page 2</option>
          <option value="2">Page 3</option>
          <option value="3">Page 4</option>
        </select>
      </div>
      `,
      'https://register.cpso.on.ca/Search-Results/'
    );
    expect(detectCurrentPageNumber(mobileSelectDoc)).toBe(1);
    const selectJump = findPageNumberControl(mobileSelectDoc, 4);
    expect(selectJump?.kind).toBe('select-option');
    expect(selectJump?.exact).toBe(true);
    expect(selectJump?.optionValue).toBe('3');

    const leapDoc = makeDoc(
      `
      <div class="pagination">
        <a class="active" href="#">1</a>
        <a href="#">2</a>
        <a href="#">3</a>
        <a href="#">4</a>
        <a href="#">5</a>
        <a href="#">Next</a>
      </div>
      `,
      'https://example.org/search'
    );
    const leap = findPageNumberControl(leapDoc, 8);
    expect(leap?.kind).toBe('numeric-link');
    expect(leap?.exact).toBe(false);
    expect(leap?.targetPage).toBe(5);

    const statusDoc = makeDoc(
      `<div class="dataTables_info">Showing 3 of 6 pages</div>`,
      'https://example.org/search'
    );
    expect(detectCurrentPageNumber(statusDoc)).toBe(3);

    const entriesDoc = makeDoc(
      `<div class="dataTables_info">Showing 1 to 10 of 60 entries</div>`,
      'https://example.org/search'
    );
    expect(detectCurrentPageNumber(entriesDoc)).toBeNull();
  });
});

describe('detectTotalPages', () => {
  it('detects total pages from Page X of Y, Showing X of Y pages, and result ranges/counts', () => {
    const pageOfDoc = makeDoc(`
      <h1>Results (Page 1 of 4)</h1>
      <div class="pagination"><button>Next</button></div>
    `);
    expect(detectTotalPages(pageOfDoc, 10, true, 1)).toEqual({
      totalPages: 4,
      totalItems: null,
      isExact: true,
    });

    const showingPagesDoc = makeDoc(`
      <div class="results-count">Showing 2 of 7 pages</div>
      <div class="pagination"><button>Next</button></div>
    `);
    expect(detectTotalPages(showingPagesDoc, 10, true, 2)).toEqual({
      totalPages: 7,
      totalItems: null,
      isExact: true,
    });

    const rangeDoc = makeDoc(`
      <div class="dataTables_info">Showing 1 to 10 of 53 entries</div>
      <div class="pagination"><button>Next</button></div>
    `);
    expect(detectTotalPages(rangeDoc, 10, true, 1)).toEqual({
      totalPages: 6,
      totalItems: 53,
      isExact: true,
    });

    const standaloneDoc = makeDoc(`
      <div class="results-count">25 doctors found</div>
      <div class="pagination"><button>Next</button></div>
    `);
    expect(detectTotalPages(standaloneDoc, 10, true, 1)).toEqual({
      totalPages: 3,
      totalItems: 25,
      isExact: true,
    });
  });

  it('detects total pages from <select>, Last links, numeric links, !hasNext, and Site Profile override', () => {
    const selectDoc = makeDoc(`
      <div class="pagination">
        <select><option selected>Page 1</option><option>Page 2</option><option>Page 5</option></select>
        <button>Next</button>
      </div>
    `);
    expect(detectTotalPages(selectDoc, 10, true, 1)).toEqual({
      totalPages: 5,
      totalItems: null,
      isExact: true,
    });

    const lastLinkDoc = makeDoc(`
      <div class="pagination">
        <a href="?page=1">1</a>
        <a href="?page=2">Next</a>
        <a href="?page=14">Last</a>
      </div>
    `);
    expect(detectTotalPages(lastLinkDoc, 10, true, 1)).toEqual({
      totalPages: 14,
      totalItems: null,
      isExact: true,
    });

    const ellipsisNumericDoc = makeDoc(`
      <div class="pagination">
        <a href="?page=1">1</a>
        <a href="?page=2">2</a>
        <span>...</span>
        <a href="?page=12">12</a>
        <a href="?page=2">Next</a>
      </div>
    `);
    expect(detectTotalPages(ellipsisNumericDoc, 10, true, 1)).toEqual({
      totalPages: 12,
      totalItems: null,
      isExact: true,
    });

    const windowNumericDoc = makeDoc(`
      <div class="pagination">
        <a href="?page=1">1</a>
        <a href="?page=2">2</a>
        <a href="?page=3">3</a>
        <a href="?page=2">Next</a>
      </div>
    `);
    expect(detectTotalPages(windowNumericDoc, 10, true, 1)).toEqual({
      totalPages: 3,
      totalItems: null,
      isExact: false,
    });

    const singleOrLastDoc = makeDoc(`<div>Only 4 doctors here</div>`);
    expect(detectTotalPages(singleOrLastDoc, 4, false, 3)).toEqual({
      totalPages: 3,
      totalItems: null,
      isExact: true,
    });

    const profileDoc = makeDoc(`
      <div class="custom-total">of 18</div>
      <div class="pagination"><button>Next</button></div>
    `);
    const profile: SiteProfile = {
      id: 'p1',
      name: 'Custom',
      enabled: true,
      hostname: 'example.org',
      pathPattern: '*',
      itemSelector: '.card',
      totalPagesSelector: '.custom-total',
      detailMode: 'auto',
      fieldOverrides: {},
      updatedAt: '',
    };
    expect(detectTotalPages(profileDoc, 10, true, 1, profile)).toEqual({
      totalPages: 18,
      totalItems: null,
      isExact: true,
    });

    const loadMoreUnknownDoc = makeDoc(`
      <div class="pager"><button>Load More</button></div>
    `);
    expect(detectTotalPages(loadMoreUnknownDoc, 10, true, null)).toEqual({
      totalPages: null,
      totalItems: null,
      isExact: false,
    });
  });
});
