import type { SiteProfile } from '../types/profile';
import type { PageDetectionSummary } from '../types/job';
import {
  extractCleanText,
  getRootDocumentsAndShadows,
  isElementVisible,
  isInExcludedChrome,
  queryAllDeep,
} from './traverse';

export type DetectedContainerType = PageDetectionSummary['containerType'];

export interface DetectionResult {
  containerType: DetectedContainerType;
  items: Element[];
  tableHeaders: string[];
  confidence: number;
  usedProfile: boolean;
}

const PAGINATION_CLASS_RE = /\b(paginat|pager|page-numbers|page-nav|breadcrumb|breadcrumbs)\b/i;
const FILTER_CLASS_RE = /\b(filter|facet|checkbox-list|radio-list|tag-cloud|social-links|menu-list)\b/i;
const UTILITY_CLASS_RE = /^(col-\w+-\d+|row|d-\w+|flex-\w+|p-\d+|m-\d+|px-\d+|py-\d+|mx-\d+|my-\d+|odd|even|alt|active|selected|first|last|item-\d+)$/i;

const PERSON_OR_CREDENTIAL_RE =
  /\b(dr\.?|prof\.?|md|m\.d\.|do|d\.o\.|mbbs|mbchb|frcpc|frcsc|facp|rn|np|pa-c|phd|physician|surgeon|doctor|doctorate|cardiology|pediatrics|internal medicine|family medicine|psychiatry|neurology|oncology|orthopedic|dermatology|radiology|anesthesiology|obstetrics|gynecology|chirurg|arzt|ärztin|kardiologie|médecin|spécialiste|specialità|læge|lege|läkare|lääkäri)\b/i;

const NAME_LIKE_RE = /\b([A-ZÄÖÅØÆÉÈÊËÎÏÔÛÙÜÇ][a-zäöåøæéèêëîïôûùüçß'-]{1,20}(?:,\s*[A-ZÄÖÅØÆÉÈÊËÎÏÔÛÙÜÇ][a-zäöåøæéèêëîïôûùüçß'-]{1,20}|\s+[A-ZÄÖÅØÆÉÈÊËÎÏÔÛÙÜÇ][a-zäöåøæéèêëîïôûùüçß'-]{1,20}))\b/;

const TABLE_HEADER_HINT_RE =
  /\b(name|physician|doctor|practitioner|provider|specialty|discipline|location|address|city|status|license|licence|gender|registration|nom|spécialité|fachgebiet|specializzazione|navn|namn|nimi)\b/i;

function hasClickableTrigger(el: Element): boolean {
  const candidates = el.querySelectorAll('a, button, [role="button"], [onclick], [ng-click], [data-href]');
  for (const cand of candidates) {
    if (cand.tagName === 'A') {
      const href = (cand.getAttribute('href') ?? '').trim().toLowerCase();
      if (href.startsWith('mailto:') || href.startsWith('tel:')) continue;
    }
    return true;
  }
  return false;
}

function isPaginationRowOrControl(row: Element): boolean {
  const clsId = `${typeof row.className === 'string' ? row.className : ''} ${row.id ?? ''}`;
  if (/\b(resultsnav|pager|pagination|footer-row|tfoot)\b/i.test(clsId)) return true;

  const cells = Array.from(row.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH');
  if (cells.length === 0) return true;
  // All <th> header row
  if (cells.every((c) => c.tagName === 'TH')) return true;

  // Single colspan cell spanning table width with pager controls
  if (cells.length === 1) {
    const colspan = Number(cells[0].getAttribute('colspan') ?? '1');
    if (colspan >= 2) {
      const hasPagerControl =
        row.querySelector('select, input[type="submit"], .pagination, [class*="pager" i]') !== null ||
        /\b(page\s*\d+\s*of\s*\d+|previous|next|suivant|weiter|nächste)\b/i.test(extractCleanText(row));
      if (hasPagerControl) return true;
    }
  }
  return false;
}

function extractTableHeaders(tableOrGrid: Element): string[] {
  const headers: string[] = [];
  const headerRow =
    tableOrGrid.querySelector('thead tr') ??
    tableOrGrid.querySelector('tr.tHeader, tr.header, [role="row"]:has([role="columnheader"])') ??
    Array.from(tableOrGrid.querySelectorAll('tr')).find((tr) =>
      Array.from(tr.children).some((c) => c.tagName === 'TH')
    );

  if (!headerRow) return headers;
  const cells = headerRow.querySelectorAll('th, td, [role="columnheader"]');
  for (const cell of cells) {
    headers.push(extractCleanText(cell));
  }
  return headers;
}

function getItemSignature(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const classes =
    typeof el.className === 'string'
      ? el.className
          .split(/\s+/)
          .map((c) => c.trim())
          .filter((c) => c && !UTILITY_CLASS_RE.test(c) && !/\d{3,}/.test(c))
          .slice(0, 3)
          .sort()
          .join('.')
      : '';
  const childTags = Array.from(el.children)
    .slice(0, 8)
    .map((c) => c.tagName.toLowerCase())
    .join(',');
  return `${tag}${classes ? '.' + classes : ''}[${childTags}]`;
}

function scoreCandidateGroup(
  items: Element[],
  containerType: DetectedContainerType,
  container: Element,
  tableHeaders: string[] = []
): number {
  if (items.length < 2) return -100;
  if (isInExcludedChrome(container)) return -100;

  const containerMeta = `${typeof container.className === 'string' ? container.className : ''} ${container.id ?? ''}`;
  if (PAGINATION_CLASS_RE.test(containerMeta) || FILTER_CLASS_RE.test(containerMeta)) {
    return -100;
  }

  let triggerCount = 0;
  let personSignals = 0;
  let totalTextLen = 0;
  let linkOnlyCount = 0;
  let filterControlCount = 0;
  const signatures = new Map<string, number>();

  for (const item of items) {
    const text = extractCleanText(item);
    totalTextLen += text.length;
    if (text.length < 4 || text.length > 3500) continue;

    if (hasClickableTrigger(item)) triggerCount++;
    if (PERSON_OR_CREDENTIAL_RE.test(text) || NAME_LIKE_RE.test(text)) {
      personSignals++;
    }

    const filterInputs = item.querySelectorAll('input[type="checkbox"], input[type="radio"]');
    if (filterInputs.length > 0 && text.length < 60) {
      filterControlCount++;
    }

    const linksTextLen = Array.from(item.querySelectorAll('a'))
      .map((a) => extractCleanText(a).length)
      .reduce((a, b) => a + b, 0);
    if (text.length < 28 && linksTextLen >= text.length * 0.85 && item.children.length <= 2) {
      linkOnlyCount++;
    }

    const sig = getItemSignature(item);
    signatures.set(sig, (signatures.get(sig) ?? 0) + 1);
  }

  if (filterControlCount >= items.length * 0.5) return -100;

  const avgTextLen = totalTextLen / items.length;
  if (avgTextLen < 5 || avgTextLen > 2500) return -100;

  const triggerRatio = triggerCount / items.length;
  const personRatio = personSignals / items.length;
  const maxSigCount = Math.max(...Array.from(signatures.values()), 0);
  const similarityRatio = maxSigCount / items.length;

  // Reject pure navigation menus (short link-only items without person/medical signals)
  if (linkOnlyCount >= items.length * 0.8 && personRatio < 0.3) {
    return -50;
  }

  // Reject numeric/pagination rows where items are tiny digits/words
  if (avgTextLen < 12 && personRatio < 0.2) {
    return -40;
  }

  let score = 0;
  score += Math.min(items.length, 25); // up to +25
  if (items.length >= 3 && items.length <= 100) score += 6;

  score += triggerRatio * 34; // up to +34
  if (triggerCount === 0 && personRatio < 0.4) score -= 35;

  score += personRatio * 36; // up to +36
  score += similarityRatio * 15; // up to +15

  if (containerType === 'table' || containerType === 'aria') {
    const headerHits = tableHeaders.filter((h) => TABLE_HEADER_HINT_RE.test(h)).length;
    score += Math.min(headerHits * 5, 20);
  }

  // Bonus for containing structured field labels or contact cues
  const sampleText = items.slice(0, 3).map((el) => extractCleanText(el)).join(' ');
  if (/\b(specialty|specialties|spécialité|fachgebiet|location|address|phone|tel|license|licence|status)\b/i.test(sampleText)) {
    score += 10;
  }

  return score;
}

interface Candidate {
  containerType: DetectedContainerType;
  items: Element[];
  tableHeaders: string[];
  score: number;
}

export function detectSearchResults(
  doc: Document,
  profile?: SiteProfile
): DetectionResult {
  if (profile?.enabled && profile.itemSelector.trim()) {
    const matched = queryAllDeep(doc, profile.itemSelector).filter(
      (el) => isElementVisible(el) && extractCleanText(el).length > 0
    );
    const firstParentTable = matched[0]?.closest('table, [role="table"], [role="grid"]');
    return {
      containerType: 'profile',
      items: matched,
      tableHeaders: firstParentTable ? extractTableHeaders(firstParentTable) : [],
      confidence: matched.length > 0 ? 1 : 0,
      usedProfile: true,
    };
  }

  const roots = getRootDocumentsAndShadows(doc);
  const candidates: Candidate[] = [];

  for (const root of roots) {
    // 1. HTML Tables & ARIA tables/grids
    const tables = root.querySelectorAll('table, [role="table"], [role="grid"]');
    for (const table of tables) {
      if (!isElementVisible(table) || isInExcludedChrome(table)) continue;
      const isAria = table.getAttribute('role') === 'table' || table.getAttribute('role') === 'grid';
      const tableHeaders = extractTableHeaders(table);

      let rawRows: Element[];
      if (isAria) {
        rawRows = Array.from(table.querySelectorAll('[role="row"]')).filter((row) => {
          const hasColumnHeaders = row.querySelectorAll('[role="columnheader"]').length > 0;
          return !hasColumnHeaders && isElementVisible(row);
        });
      } else {
        const tbodies = Array.from(table.querySelectorAll(':scope > tbody'));
        const rowSource = tbodies.length > 0 ? tbodies.flatMap((tb) => Array.from(tb.children)) : Array.from(table.querySelectorAll('tr'));
        rawRows = rowSource.filter(
          (tr) =>
            tr.tagName === 'TR' &&
            !tr.closest('thead, tfoot') &&
            isElementVisible(tr) &&
            !isPaginationRowOrControl(tr) &&
            extractCleanText(tr).length > 0
        );
      }

      if (rawRows.length >= 2) {
        const type: DetectedContainerType = isAria ? 'aria' : 'table';
        const score = scoreCandidateGroup(rawRows, type, table, tableHeaders);
        if (score > 15) {
          candidates.push({ containerType: type, items: rawRows, tableHeaders, score });
        }
      }
    }

    // 2. Semantic Lists (ul, ol, role="list")
    const lists = root.querySelectorAll('ul, ol, [role="list"]');
    for (const list of lists) {
      if (!isElementVisible(list) || isInExcludedChrome(list)) continue;
      const isAria = list.getAttribute('role') === 'list';
      const items = Array.from(list.children).filter((child) => {
        if (!isElementVisible(child)) return false;
        if (isAria) return child.getAttribute('role') === 'listitem';
        return child.tagName === 'LI';
      });
      if (items.length >= 2) {
        const type: DetectedContainerType = isAria ? 'aria' : 'list';
        const score = scoreCandidateGroup(items, type, list);
        if (score > 15) {
          candidates.push({ containerType: type, items, tableHeaders: [], score });
        }
      }
    }

    // 3. Definition Lists (<dl>) representing directory entries (each <dt> has a person/trigger)
    const dls = root.querySelectorAll('dl');
    for (const dl of dls) {
      if (!isElementVisible(dl) || isInExcludedChrome(dl)) continue;
      const dts = Array.from(dl.children).filter(
        (c) => c.tagName === 'DT' && isElementVisible(c)
      );
      if (dts.length >= 2) {
        // Distinguish directory <dl> from single-profile field-label <dl>
        const clickableDts = dts.filter((dt) => hasClickableTrigger(dt));
        if (clickableDts.length >= dts.length * 0.6) {
          const score = scoreCandidateGroup(dts, 'dl', dl);
          if (score > 15) {
            candidates.push({ containerType: 'dl', items: dts, tableHeaders: [], score });
          }
        }
      }
    }

    // 4. Repeating card/row containers (div, article, section)
    const allContainers = root.querySelectorAll('main, section, div, article');
    const checkedParents = new Set<Element>();
    for (const parent of allContainers) {
      if (checkedParents.has(parent)) continue;
      checkedParents.add(parent);
      if (!isElementVisible(parent) || isInExcludedChrome(parent)) continue;

      const cardChildren = Array.from(parent.children).filter(
        (child) =>
          (child.tagName === 'DIV' ||
            child.tagName === 'ARTICLE' ||
            child.tagName === 'SECTION') &&
          isElementVisible(child) &&
          !isInExcludedChrome(child) &&
          extractCleanText(child).length >= 10
      );
      if (cardChildren.length < 2) continue;

      // Group siblings by normalized tag + first semantic class
      const groups = new Map<string, Element[]>();
      for (const child of cardChildren) {
        const tag = child.tagName.toLowerCase();
        const firstSemanticClass =
          typeof child.className === 'string'
            ? child.className
                .split(/\s+/)
                .find((c) => c && !UTILITY_CLASS_RE.test(c) && !/\d{3,}/.test(c)) ?? ''
            : '';
        const key = `${tag}:${firstSemanticClass}`;
        const arr = groups.get(key) ?? [];
        arr.push(child);
        groups.set(key, arr);
      }

      for (const groupItems of groups.values()) {
        if (groupItems.length < 2) continue;
        const score = scoreCandidateGroup(groupItems, 'cards', parent);
        if (score > 18) {
          candidates.push({
            containerType: 'cards',
            items: groupItems,
            tableHeaders: [],
            score,
          });
        }
      }
    }
  }

  if (candidates.length === 0) {
    return {
      containerType: 'none',
      items: [],
      tableHeaders: [],
      confidence: 0,
      usedProfile: false,
    };
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  const confidence = Math.max(0, Math.min(1, best.score / 85));

  return {
    containerType: best.containerType,
    items: best.items,
    tableHeaders: best.tableHeaders,
    confidence,
    usedProfile: false,
  };
}
