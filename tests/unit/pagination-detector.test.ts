import { describe, expect, it } from 'vitest';
import { detectPaginationControl } from '@/lib/dom/pagination-detector';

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
});
