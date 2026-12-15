import type { PageDetectionSummary } from '../types/job';
import type { SiteProfile } from '../types/profile';
import { extractCleanText, getRootDocumentsAndShadows, isElementVisible, isInExcludedChrome, queryAllDeep } from './traverse';

export interface PaginationCandidate {
  element: Element;
  kind: PageDetectionSummary['nextKind'];
  label: string;
  href?: string;
}

export interface PageJumpControl {
  element: Element;
  kind: 'numeric-link' | 'select-option';
  targetPage: number;
  exact: boolean;
  optionValue?: string;
  href?: string;
}

export interface TotalPagesDetection {
  totalPages: number | null;
  totalItems: number | null;
  isExact: boolean;
}

const PAGER_CONTAINER_SELECTOR =
  '.pagination, .pager, .pages, .nav-links, .dataTables_paginate, .custom-pagination-container, [class*="paginat" i], [id*="paginat" i], [aria-label*="paginat" i], .resultsNav';

const PAGE_SELECT_OPTION_RE = /^(?:page\s+)?(\d{1,4})(?:\s+of\s+(\d{1,4}))?$/i;
const PAGE_STATUS_TEXT_RE =
  /\b(?:page\s+(\d{1,4})\s+of\s+\d{1,4}|showing\s+(\d{1,4})\s+of\s+\d{1,4}\s+pages?)\b/i;
const PAGE_OF_TOTAL_RE =
  /\b(?:page|seite|pagina|página|sida|side|sivu)\s+\d{1,4}\s*(?:of|\/|sur|von|di|de|av|af)\s*([\d,]+)\b|\bshowing\s+\d{1,4}\s+of\s+([\d,]+)\s+pages?\b/i;
const RESULT_RANGE_RE =
  /\b([\d,]+)\s*(?:to|–|-|—|à|bis|a|til|till)\s*([\d,]+)\s*(?:of|sur|von|di|de|av|af)\s*([\d,]+)\b(?!\s*pages?\b)/i;
const STANDALONE_COUNT_RE =
  /\b([\d,]+)\s+(?:results?|items?|doctors?|physicians?|records?|entries|practitioners?|providers?|matches|résultats?|ergebnisse)\b/i;
const LAST_CONTROL_RE =
  /^(last(\s+page)?|derni[èe]re?(\s+page)?|letzte(\s+seite)?|ultima(\s+pagina)?|sidste|siste|sista|viimeinen)$/i;
const INFO_ELEMENT_SELECTOR =
  '.dataTables_info, [class*="page-info" i], [class*="results-count" i], [class*="result-count" i], [class*="total-results" i], [id*="pageInfo" i], [class*="showing" i], [class*="summary" i], [class*="pager-info" i], [class*="pagination-info" i]';

const MULTILINGUAL_NEXT_RE =
  /^(next(\s+page)?|suivant(e)?|page\s+suivante|weiter|nächste(\s+seite)?|successiv[oa]|avanti|prossim[oa]|pagina\s+successiva|næste(\s+side)?|neste(\s+side)?|nästa(\s+sida)?|seuraava(\s+sivu)?)$/i;

const DIRECTIONAL_SYMBOL_RE = /^([>»›→]|>>)$/;

const SERVER_BATCH_NEXT_RE =
  /^(search\s+next\s+records|next\s+records|next\s+batch|fetch\s+more|next\s+\d+)$/i;

const LOAD_MORE_RE =
  /^(load\s+more|show\s+more|see\s+more|view\s+more|voir\s+plus|afficher\s+plus|mehr\s+laden|mehr\s+anzeigen|mostra\s+altri|vis\s+flere|visa\s+fler|näytä\s+lisää)(\s+(results|items|doctors|physicians|records))?$/i;

const PAGINATION_CONTAINER_RE =
  /\b(paginat|pager|pages|page-nav|resultsnav|datatables_paginate|sb-ajax-pagination|nav-links)\b/i;

export function isControlDisabled(el: Element): boolean {
  if (el.hasAttribute('disabled')) return true;
  if (el.getAttribute('aria-disabled')?.toLowerCase() === 'true') return true;
  const cls = typeof el.className === 'string' ? el.className : '';
  if (/\b(disabled|is-disabled|inactive)\b/i.test(cls)) return true;

  const disabledParent = el.closest('li.disabled, .disabled, [aria-disabled="true"]');
  if (disabledParent && disabledParent !== el) {
    // Allow if parent isn't just wrapping a broader container, check li or span
    if (
      disabledParent.tagName === 'LI' ||
      disabledParent.classList.contains('paginate_button') ||
      disabledParent.getAttribute('aria-disabled') === 'true'
    ) {
      return true;
    }
  }

  const view = el.ownerDocument?.defaultView;
  if (view && typeof view.getComputedStyle === 'function') {
    const style = view.getComputedStyle(el);
    if (style.pointerEvents === 'none') return true;
  }

  if (el.tagName === 'A') {
    const href = (el.getAttribute('href') ?? '').trim();
    if (!href && !el.hasAttribute('onclick') && !el.hasAttribute('ng-click') && !el.getAttribute('data-page')) {
      // DataTables disabled next buttons are sometimes <a class="paginate_button next disabled"> with no href
      if (/\bdisabled\b/i.test(cls)) return true;
    }
  }

  return false;
}

function getControlLabel(el: Element): string {
  if (el.tagName === 'INPUT') {
    const val = (el as HTMLInputElement).value?.trim();
    if (val) return val;
  }
  const text = extractCleanText(el);
  if (text) return text;
  return (
    el.getAttribute('aria-label')?.trim() ||
    el.getAttribute('title')?.trim() ||
    el.getAttribute('data-label')?.trim() ||
    ''
  );
}

function isInPaginationContext(el: Element): boolean {
  let cur: Element | null = el;
  let depth = 0;
  while (cur && depth < 6) {
    const meta = `${typeof cur.className === 'string' ? cur.className : ''} ${cur.id ?? ''} ${cur.getAttribute('aria-label') ?? ''}`;
    if (PAGINATION_CONTAINER_RE.test(meta)) return true;
    if (cur.tagName === 'NAV' && /paginat|page/i.test(meta)) return true;
    cur = cur.parentElement;
    depth++;
  }
  // Check if siblings are numeric page links
  const parent = el.parentElement?.parentElement ?? el.parentElement;
  if (parent) {
    const items = Array.from(parent.querySelectorAll('a, button'));
    const numericCount = items.filter((item) => /^\d{1,3}$/.test(extractCleanText(item))).length;
    if (numericCount >= 2) return true;
  }
  return false;
}

function isActivePageElement(el: Element): boolean {
  if (el.getAttribute('aria-current')?.toLowerCase() === 'page') return true;
  const cls = typeof el.className === 'string' ? el.className : '';
  if (/\b(active|current|is-active)\b/i.test(cls)) return true;
  const parent = el.parentElement;
  if (parent && parent.tagName === 'LI') {
    const pCls = typeof parent.className === 'string' ? parent.className : '';
    if (/\b(active|current|is-active)\b/i.test(pCls)) return true;
  }
  return false;
}

function detectActivePageNumberInScope(scope: ParentNode): number | null {
  const activeEls = scope.querySelectorAll(
    '[aria-current="page"], .active, .current, .is-active, .paginate_button.current, strong, span.current'
  );
  for (const activeEl of activeEls) {
    if (!isElementVisible(activeEl)) continue;
    const txt = extractCleanText(activeEl);
    if (/^\d{1,4}$/.test(txt)) return Number(txt);
  }

  const selects = scope.querySelectorAll('select');
  for (const sel of selects) {
    if (!isElementVisible(sel)) continue;
    const selectEl = sel as HTMLSelectElement;
    const options = Array.from(selectEl.querySelectorAll('option')) as HTMLOptionElement[];
    const selectedOpt =
      (selectEl.selectedIndex >= 0 ? selectEl.options?.[selectEl.selectedIndex] : undefined) ??
      options.find((opt) => opt.selected || opt.hasAttribute('selected')) ??
      options.find((opt) => opt.value === selectEl.value) ??
      options[0];
    if (selectedOpt) {
      const optText = (selectedOpt.textContent ?? '').trim();
      const m = PAGE_SELECT_OPTION_RE.exec(optText);
      if (m) return Number(m[1]);
    }
  }

  return null;
}

function detectActivePageNumber(doc: Document, scope: ParentNode): number | null {
  const inScope = detectActivePageNumberInScope(scope);
  if (inScope !== null) return inScope;

  if (scope instanceof Element) {
    const scopeText = extractCleanText(scope);
    const m = PAGE_STATUS_TEXT_RE.exec(scopeText);
    if (m) {
      const parsed = Number(m[1] ?? m[2]);
      if (Number.isFinite(parsed) && parsed >= 1) return parsed;
    }
  }

  try {
    const url = new URL(doc.location?.href || '');
    const p =
      url.searchParams.get('paged') ||
      url.searchParams.get('page') ||
      url.searchParams.get('p') ||
      url.searchParams.get('pageNumber') ||
      url.searchParams.get('pageNum');
    if (p && /^\d{1,4}$/.test(p)) return Number(p);
  } catch {
    // ignore
  }
  return null;
}

function collectVisiblePagerContainers(doc: Document, profile?: SiteProfile): Element[] {
  const roots = getRootDocumentsAndShadows(doc);
  const containers: Element[] = [];
  const seen = new Set<Element>();

  const addContainer = (el: Element | null | undefined) => {
    if (!el || seen.has(el) || !isElementVisible(el)) return;
    seen.add(el);
    containers.push(el);
  };

  // If a site profile defines nextSelector, prefer the pagination container enclosing it
  if (profile?.enabled && profile.nextSelector?.trim()) {
    const profileNextMatches = queryAllDeep(doc, profile.nextSelector.trim());
    for (const nextEl of profileNextMatches) {
      if (!isElementVisible(nextEl)) continue;
      const closestPager = nextEl.closest(PAGER_CONTAINER_SELECTOR) ?? nextEl.parentElement;
      addContainer(closestPager);
    }
  }

  for (const root of roots) {
    const found = Array.from(root.querySelectorAll(PAGER_CONTAINER_SELECTOR));
    for (const container of found) {
      addContainer(container);
    }
  }

  return containers;
}

export function detectCurrentPageNumber(doc: Document, profile?: SiteProfile): number | null {
  const containers = collectVisiblePagerContainers(doc, profile);
  for (const container of containers) {
    const active = detectActivePageNumberInScope(container);
    if (active !== null) return active;
  }

  // Fallback: "Page X of Y" or "Showing X of Y pages" inside visible pager/info elements
  const roots = getRootDocumentsAndShadows(doc);
  for (const container of containers) {
    const m = PAGE_STATUS_TEXT_RE.exec(extractCleanText(container));
    if (m) {
      const parsed = Number(m[1] ?? m[2]);
      if (Number.isFinite(parsed) && parsed >= 1) return parsed;
    }
  }
  for (const root of roots) {
    const infoEls = root.querySelectorAll(
      '.dataTables_info, [class*="page-info" i], [class*="results-count" i], [id*="pageInfo" i], [class*="showing" i]'
    );
    for (const el of infoEls) {
      if (!isElementVisible(el)) continue;
      const m = PAGE_STATUS_TEXT_RE.exec(extractCleanText(el));
      if (m) {
        const parsed = Number(m[1] ?? m[2]);
        if (Number.isFinite(parsed) && parsed >= 1) return parsed;
      }
    }
  }

  // Fallback: URL query param
  try {
    const url = new URL(doc.location?.href || '');
    const p =
      url.searchParams.get('paged') ||
      url.searchParams.get('page') ||
      url.searchParams.get('p') ||
      url.searchParams.get('pageNumber') ||
      url.searchParams.get('pageNum');
    if (p && /^\d{1,4}$/.test(p)) return Number(p);
  } catch {
    // ignore
  }
  return null;
}

export function findPageNumberControl(
  doc: Document,
  targetPage: number,
  profile?: SiteProfile
): PageJumpControl | null {
  if (!Number.isInteger(targetPage) || targetPage < 1) return null;

  const containers = collectVisiblePagerContainers(doc, profile);
  const currentActive = detectCurrentPageNumber(doc, profile);
  let bestLeap: PageJumpControl | null = null;

  for (const container of containers) {
    const controls = Array.from(container.querySelectorAll('a, button, [role="button"]'));
    for (const el of controls) {
      if (!isElementVisible(el) || isControlDisabled(el) || isActivePageElement(el)) continue;
      const txt = extractCleanText(el);
      if (!/^\d{1,4}$/.test(txt)) continue;
      const pageNum = Number(txt);
      const href = el.tagName === 'A' ? el.getAttribute('href') ?? undefined : undefined;

      if (pageNum === targetPage) {
        return {
          element: el,
          kind: 'numeric-link',
          targetPage,
          exact: true,
          href,
        };
      }

      if (
        pageNum < targetPage &&
        (currentActive === null || pageNum > currentActive) &&
        (!bestLeap || pageNum > bestLeap.targetPage)
      ) {
        bestLeap = {
          element: el,
          kind: 'numeric-link',
          targetPage: pageNum,
          exact: false,
          href,
        };
      }
    }

    const selects = Array.from(container.querySelectorAll('select'));
    for (const sel of selects) {
      if (!isElementVisible(sel) || isControlDisabled(sel)) continue;
      const selectEl = sel as HTMLSelectElement;
      const options = Array.from(selectEl.querySelectorAll('option')) as HTMLOptionElement[];
      for (const opt of options) {
        const optText = (opt.textContent ?? '').trim();
        const m = PAGE_SELECT_OPTION_RE.exec(optText);
        if (!m) continue;
        const pageNum = Number(m[1]);
        const isSelected = opt.selected || opt.hasAttribute('selected');
        if (pageNum === targetPage && !isSelected) {
          return {
            element: selectEl,
            kind: 'select-option',
            targetPage,
            exact: true,
            optionValue: opt.getAttribute('value') ?? opt.value,
          };
        }
      }
    }
  }

  return bestLeap;
}

export function detectPaginationControl(
  doc: Document,
  profile?: SiteProfile
): PaginationCandidate | null {
  // 1. Tier 2 Profile override
  if (profile?.enabled && profile.nextSelector?.trim()) {
    const matches = queryAllDeep(doc, profile.nextSelector.trim());
    for (const el of matches) {
      if (isElementVisible(el) && !isControlDisabled(el)) {
        return {
          element: el,
          kind: 'profile',
          label: getControlLabel(el) || 'Next (Profile)',
          href: el.tagName === 'A' ? el.getAttribute('href') ?? undefined : undefined,
        };
      }
    }
    return null;
  }

  const roots = getRootDocumentsAndShadows(doc);

  // 2. rel="next"
  for (const root of roots) {
    const relNextLinks = Array.from(root.querySelectorAll('a[rel~="next"], link[rel~="next"]'));
    for (const el of relNextLinks) {
      if (el.tagName === 'LINK') {
        const href = el.getAttribute('href');
        if (href) {
          return { element: el, kind: 'rel-next', label: 'rel=next', href };
        }
        continue;
      }
      if (isElementVisible(el) && !isControlDisabled(el)) {
        return {
          element: el,
          kind: 'rel-next',
          label: getControlLabel(el) || 'Next',
          href: el.getAttribute('href') ?? undefined,
        };
      }
    }
  }

  // Gather all interactive candidates across roots
  const allControls: Element[] = [];
  for (const root of roots) {
    allControls.push(
      ...Array.from(
        root.querySelectorAll('a, button, input[type="submit"], input[type="button"], [role="button"]')
      )
    );
  }

  // 3. Multilingual Next buttons/links (and directional symbols inside pagination containers)
  const multilingualMatches: PaginationCandidate[] = [];
  const serverBatchMatches: PaginationCandidate[] = [];
  const loadMoreMatches: PaginationCandidate[] = [];

  for (const el of allControls) {
    if (!isElementVisible(el)) continue;
    // Allow pagination inside <nav aria-label="Pagination"> or table footer, reject site top nav/header/footer unless clearly pagination
    const inPagination = isInPaginationContext(el);
    if (!inPagination && isInExcludedChrome(el)) continue;

    const label = getControlLabel(el);
    const ariaOrTitle = `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''}`.trim();
    const className = typeof el.className === 'string' ? el.className : '';

    if (isControlDisabled(el)) continue;

    if (
      MULTILINGUAL_NEXT_RE.test(label) ||
      MULTILINGUAL_NEXT_RE.test(ariaOrTitle) ||
      (DIRECTIONAL_SYMBOL_RE.test(label) && (inPagination || /\bnext\b/i.test(`${ariaOrTitle} ${className}`))) ||
      (/\b(next|paginate_button\s+next|ajax-paginate)\b/i.test(className) &&
        /\bnext\b/i.test(`${label} ${ariaOrTitle} ${className}`) &&
        !/\bprev/i.test(`${label} ${ariaOrTitle} ${className}`))
    ) {
      multilingualMatches.push({
        element: el,
        kind: 'multilingual-next',
        label: label || ariaOrTitle || 'Next',
        href: el.tagName === 'A' ? el.getAttribute('href') ?? undefined : undefined,
      });
      continue;
    }

    if (SERVER_BATCH_NEXT_RE.test(label) || SERVER_BATCH_NEXT_RE.test(ariaOrTitle)) {
      serverBatchMatches.push({
        element: el,
        kind: 'server-batch',
        label: label || ariaOrTitle,
        href: el.tagName === 'A' ? el.getAttribute('href') ?? undefined : undefined,
      });
      continue;
    }

    if (LOAD_MORE_RE.test(label) || LOAD_MORE_RE.test(ariaOrTitle)) {
      loadMoreMatches.push({
        element: el,
        kind: 'load-more',
        label: label || ariaOrTitle,
      });
    }
  }

  if (multilingualMatches.length > 0) {
    // Prefer candidates explicitly inside a pagination container
    multilingualMatches.sort((a, b) => {
      const aIn = isInPaginationContext(a.element) ? 1 : 0;
      const bIn = isInPaginationContext(b.element) ? 1 : 0;
      return bIn - aIn;
    });
    return multilingualMatches[0];
  }

  // 4. Two-tier fallback (e.g., DataTables Next is disabled, server-batch button still enabled)
  if (serverBatchMatches.length > 0) {
    return serverBatchMatches[0];
  }

  // 5. Active-page + 1 numeric pagination links
  for (const root of roots) {
    const pagerContainers = Array.from(
      root.querySelectorAll(
        '.pagination, .pager, .pages, .nav-links, [class*="paginat" i], [aria-label*="paginat" i], .resultsNav'
      )
    );
    for (const container of pagerContainers) {
      if (!isElementVisible(container)) continue;
      const activeNum = detectActivePageNumber(doc, container);
      if (activeNum === null) continue;
      const targetStr = String(activeNum + 1);
      const links = Array.from(container.querySelectorAll('a, button'));
      for (const link of links) {
        if (!isElementVisible(link) || isControlDisabled(link)) continue;
        const txt = extractCleanText(link);
        if (txt === targetStr) {
          return {
            element: link,
            kind: 'numeric',
            label: `Page ${targetStr}`,
            href: link.tagName === 'A' ? link.getAttribute('href') ?? undefined : undefined,
          };
        }
      }
    }
  }

  // 6. Load More button
  if (loadMoreMatches.length > 0) {
    return loadMoreMatches[0];
  }

  return null;
}

function parseIntToken(raw: string | undefined): number | null {
  if (!raw) return null;
  const normalized = raw.replace(/,/g, '').trim();
  if (!/^\d{1,6}$/.test(normalized)) return null;
  const n = Number(normalized);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

function extractPageFromUrlOrData(el: Element, container: Element): number | null {
  const href = el.getAttribute('href') ?? '';
  if (href && !href.startsWith('#') && !/^javascript:/i.test(href)) {
    try {
      const url = new URL(href, 'https://placeholder.local');
      const p =
        url.searchParams.get('paged') ||
        url.searchParams.get('page') ||
        url.searchParams.get('p') ||
        url.searchParams.get('pageNumber') ||
        url.searchParams.get('pageNum');
      const parsed = parseIntToken(p ?? undefined);
      if (parsed !== null && parsed <= 10000) return parsed;
    } catch {
      // ignore invalid URL
    }
  }

  const dataPage = el.getAttribute('data-page');
  if (dataPage && /^\d{1,4}$/.test(dataPage.trim())) {
    const rawNum = Number(dataPage.trim());
    // Check if sibling link "1" uses 0-based data-page="0"
    const isZeroBased = Array.from(container.querySelectorAll('[data-page="0"]')).some(
      (sib) => extractCleanText(sib) === '1'
    );
    const adjusted = isZeroBased ? rawNum + 1 : rawNum;
    if (adjusted >= 1 && adjusted <= 10000) return adjusted;
  }

  return null;
}

/**
 * Infers total page and item counts from the page (Site Profile override, absent Next control,
 * "Page X of Y" / result ranges, <select>, "Last" links, or numeric page links).
 */
export function detectTotalPages(
  doc: Document,
  itemsPerPage: number,
  hasNext: boolean,
  currentPageHint: number | null,
  profile?: SiteProfile
): TotalPagesDetection {
  // 1. Site Profile explicit totalPagesSelector override
  if (profile?.enabled && profile.totalPagesSelector?.trim()) {
    const matches = queryAllDeep(doc, profile.totalPagesSelector.trim());
    for (const el of matches) {
      if (!isElementVisible(el)) continue;
      const text = extractCleanText(el);
      if (!text) continue;
      const ofMatch = /\b(?:of|\/|sur|von|di|de|av|af)\s*([\d,]+)\b/i.exec(text);
      const explicitVal = parseIntToken(ofMatch?.[1]);
      if (explicitVal !== null && explicitVal <= 10000) {
        return { totalPages: explicitVal, totalItems: null, isExact: true };
      }
      const allNums = text.match(/[\d,]+/g);
      const lastVal = allNums && allNums.length > 0 ? parseIntToken(allNums[allNums.length - 1]) : null;
      if (lastVal !== null && lastVal <= 10000) {
        return { totalPages: lastVal, totalItems: null, isExact: true };
      }
    }
  }

  // 2. No Next control -> current page is the final page
  if (!hasNext) {
    const cur = Math.max(1, currentPageHint ?? detectCurrentPageNumber(doc, profile) ?? 1);
    return {
      totalPages: cur,
      totalItems: cur === 1 && itemsPerPage > 0 ? itemsPerPage : null,
      isExact: true,
    };
  }

  const containers = collectVisiblePagerContainers(doc, profile);
  const roots = getRootDocumentsAndShadows(doc);

  // 3. Explicit page status ("Page X of Y", "Showing X of Y pages") and result counts
  let parsedTotalPages: number | null = null;
  let parsedTotalItems: number | null = null;
  let effectivePerPage = itemsPerPage;

  const inspectStatusText = (text: string, allowResultCounts: boolean) => {
    if (!text || text.length > 260) return;

    if (parsedTotalPages === null) {
      const pageOfMatch = PAGE_OF_TOTAL_RE.exec(text);
      const val = parseIntToken(pageOfMatch?.[1] ?? pageOfMatch?.[2]);
      if (val !== null && val <= 10000) {
        parsedTotalPages = val;
      }
    }

    if (allowResultCounts && parsedTotalItems === null) {
      const rangeMatch = RESULT_RANGE_RE.exec(text);
      if (rangeMatch) {
        const start = parseIntToken(rangeMatch[1]);
        const end = parseIntToken(rangeMatch[2]);
        const total = parseIntToken(rangeMatch[3]);
        if (
          start !== null &&
          end !== null &&
          total !== null &&
          end >= start &&
          total >= end &&
          total <= 100000
        ) {
          parsedTotalItems = total;
          if (start === 1 && end - start + 1 > 0) {
            effectivePerPage = end - start + 1;
          }
          return;
        }
      }

      const standaloneMatch = STANDALONE_COUNT_RE.exec(text);
      const countVal = parseIntToken(standaloneMatch?.[1]);
      if (countVal !== null && countVal >= Math.max(1, itemsPerPage) && countVal <= 100000) {
        parsedTotalItems = countVal;
      }
    }
  };

  for (const container of containers) {
    inspectStatusText(extractCleanText(container), true);
  }

  for (const root of roots) {
    const infoEls = root.querySelectorAll(INFO_ELEMENT_SELECTOR);
    for (const el of infoEls) {
      if (!isElementVisible(el)) continue;
      if (el.querySelectorAll('tr').length > 2) continue;
      inspectStatusText(extractCleanText(el), true);
    }
    for (const heading of root.querySelectorAll('h1, h2')) {
      if (!isElementVisible(heading)) continue;
      inspectStatusText(extractCleanText(heading), false);
    }
  }

  if (parsedTotalPages !== null || parsedTotalItems !== null) {
    const computedPages =
      parsedTotalPages ??
      (parsedTotalItems !== null && effectivePerPage > 0
        ? Math.max(1, Math.ceil(parsedTotalItems / effectivePerPage))
        : null);
    return {
      totalPages: computedPages,
      totalItems: parsedTotalItems,
      isExact: true,
    };
  }

  // 4. Page <select> dropdown inside pager containers
  for (const container of containers) {
    const selects = Array.from(container.querySelectorAll('select'));
    for (const sel of selects) {
      if (!isElementVisible(sel)) continue;
      let maxOpt = 0;
      for (const opt of Array.from(sel.querySelectorAll('option'))) {
        const optText = (opt.textContent ?? '').trim();
        const m = PAGE_SELECT_OPTION_RE.exec(optText);
        if (!m) continue;
        const explicitTotal = parseIntToken(m[2]);
        const optNum = parseIntToken(m[1]);
        const candidate = explicitTotal ?? optNum;
        if (candidate !== null && candidate > maxOpt && candidate <= 10000) {
          maxOpt = candidate;
        }
      }
      if (maxOpt >= 2) {
        return { totalPages: maxOpt, totalItems: null, isExact: true };
      }
    }
  }

  // 5. Explicit "Last" page control inside pager containers
  for (const container of containers) {
    const controls = Array.from(container.querySelectorAll('a, button, [role="button"]'));
    for (const el of controls) {
      if (!isElementVisible(el)) continue;
      const label = getControlLabel(el);
      const ariaOrTitle = `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''}`.trim();
      if (LAST_CONTROL_RE.test(label) || LAST_CONTROL_RE.test(ariaOrTitle)) {
        const lastPage = extractPageFromUrlOrData(el, container);
        if (lastPage !== null && lastPage >= 2) {
          return { totalPages: lastPage, totalItems: null, isExact: true };
        }
      }
    }
  }

  // 6. Numeric page links inside pager containers
  let bestMaxNumeric = 0;
  let numericIsExact = false;
  for (const container of containers) {
    const nodes = Array.from(container.querySelectorAll('a, button, span, li'));
    let localMax = 0;
    for (const node of nodes) {
      if (!isElementVisible(node)) continue;
      const txt = extractCleanText(node);
      if (/^\d{1,4}$/.test(txt)) {
        const num = Number(txt);
        if (num >= 1 && num <= 10000 && num > localMax) {
          localMax = num;
        }
      }
    }
    if (localMax >= 2 && localMax > bestMaxNumeric) {
      bestMaxNumeric = localMax;
      const containerText = extractCleanText(container);
      // If an ellipsis precedes the highest displayed page number (e.g., "1 2 ... 15"), 15 is exact.
      const middleEllipsisRe = new RegExp(`(?:\\.{3}|…)\\s*${localMax}\\b`);
      numericIsExact = middleEllipsisRe.test(containerText);
    }
  }

  if (bestMaxNumeric >= 2) {
    const adjusted = Math.max(bestMaxNumeric, currentPageHint ?? 1);
    return {
      totalPages: adjusted,
      totalItems: null,
      isExact: numericIsExact,
    };
  }

  return { totalPages: null, totalItems: null, isExact: false };
}
