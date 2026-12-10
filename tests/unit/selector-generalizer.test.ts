import { describe, expect, it } from 'vitest';
import {
  generalizeRelativeSelector,
  generalizeSelectorFromClicks,
  generalizeSingleSelector,
} from '@/lib/dom/selector-generalizer';

function makeDoc(html: string): Document {
  const doc = document.implementation.createHTMLDocument('Selector Test');
  doc.body.innerHTML = html;
  return doc;
}

describe('selector-generalizer', () => {
  it('generalizes two clicked directory items into one selector matching all items while stripping volatile classes', () => {
    const doc = makeDoc(`
      <div id="results-wrapper">
        <div id="row_0" class="doc-tile active odd"><a class="profile-link" href="/1">Dr. A</a></div>
        <div id="row_1" class="doc-tile even"><a class="profile-link" href="/2">Dr. B</a></div>
        <div id="row_2" class="doc-tile odd"><a class="profile-link" href="/3">Dr. C</a></div>
      </div>
    `);

    const r0 = doc.getElementById('row_0')!;
    const r1 = doc.getElementById('row_1')!;
    const { selector, matchCount } = generalizeSelectorFromClicks([r0, r1], doc);

    expect(matchCount).toBe(3);
    expect(selector).not.toContain('active');
    expect(selector).not.toContain('row_0');
  });

  it('generalizes single Next button and relative trigger inside an item', () => {
    const doc = makeDoc(`
      <div class="cards">
        <div class="card"><div class="head"><a class="go-btn" href="/d/1">Dr. A</a></div></div>
      </div>
      <div class="pager"><button id="next-page-btn" class="pager-btn hover">Next</button></div>
    `);

    const nextSel = generalizeSingleSelector(doc.getElementById('next-page-btn')!, doc);
    expect(nextSel).toBe('#next-page-btn');

    const card = doc.querySelector('.card')!;
    const link = doc.querySelector('.go-btn')!;
    const rel = generalizeRelativeSelector(card, link);
    expect(card.querySelector(rel)).toBe(link);
  });
});
