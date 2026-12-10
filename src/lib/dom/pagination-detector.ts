import type { PageDetectionSummary } from '../types/job';
import type { SiteProfile } from '../types/profile';
import { extractCleanText, getRootDocumentsAndShadows, isElementVisible, isInExcludedChrome, queryAllDeep } from './traverse';

export interface PaginationCandidate {
  element: Element;
  kind: PageDetectionSummary['nextKind'];
  label: string;
  href?: string;
}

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

function detectActivePageNumber(doc: Document, scope: ParentNode): number | null {
  const activeEl = scope.querySelector(
    '[aria-current="page"], .active, .current, .is-active, strong, span.current'
  );
  if (activeEl) {
    const txt = extractCleanText(activeEl);
    if (/^\d{1,4}$/.test(txt)) return Number(txt);
  }
  try {
    const url = new URL(doc.location?.href || '');
    const p = url.searchParams.get('paged') || url.searchParams.get('page') || url.searchParams.get('p');
    if (p && /^\d{1,4}$/.test(p)) return Number(p);
  } catch {
    // ignore
  }
  return null;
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
