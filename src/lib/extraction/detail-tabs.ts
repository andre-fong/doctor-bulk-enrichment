import { waitForDomStability } from '../dom/stability';
import { extractCleanText, isElementVisible, queryAllDeep } from '../dom/traverse';
import type { ExtractedDetailPayload, KvPair } from '../types/messages';
import type { SiteProfile } from '../types/profile';
import { CORE_FIELDS, type DoctorCoreFields } from '../types/schema';
import { extractKeyValuePairs } from './kv-extractor';
import { extractEmailsFromText, extractPhonesFromText } from './patterns';
import { INNER_TAB_BLOCKLIST_RE, INNER_TAB_KEYWORDS_RE } from './synonyms';

const TAB_TRIGGER_SELECTOR = [
  '[role="tab"]',
  '.nav-tabs a',
  '.nav-tabs button',
  '.tabs a',
  '.tabs button',
  '[data-bs-toggle="tab"]',
  '[data-toggle="tab"]',
  'a[tab]',
  'button[data-tab]',
].join(', ');

function findDetailRoot(doc: Document, profile?: SiteProfile): Element {
  if (profile?.enabled && profile.detailRootSelector?.trim()) {
    const match = queryAllDeep(doc, profile.detailRootSelector.trim())[0];
    if (match) return match;
  }

  const preferred = doc.querySelector(
    'main, [role="main"], .mainProfile, .single-physician-content, .profile-detail, .detail-view, article'
  );
  if (preferred && extractCleanText(preferred, true).length > 30) {
    return preferred;
  }
  return doc.body ?? doc.documentElement;
}

function isSafeInnerTab(el: Element, docUrl: string): boolean {
  const label = extractCleanText(el);
  if (!label || label.length > 60) return false;
  if (INNER_TAB_BLOCKLIST_RE.test(label)) return false;
  if (!INNER_TAB_KEYWORDS_RE.test(label)) return false;

  if (el.tagName === 'A') {
    const rawHref = (el.getAttribute('href') ?? '').trim();
    if (rawHref && !rawHref.startsWith('#') && !/^javascript:/i.test(rawHref)) {
      try {
        const resolved = new URL(rawHref, docUrl);
        const current = new URL(docUrl);
        if (resolved.pathname !== current.pathname || resolved.origin !== current.origin) {
          return false;
        }
      } catch {
        return false;
      }
    }
  }

  return isElementVisible(el);
}

function findHeadingName(root: Element, doc: Document): string {
  const candidates = [
    ...Array.from(root.querySelectorAll('h1, h2, .physician-heading h1, .tabHeader h2, .profile-name')),
    ...Array.from(doc.querySelectorAll('h1')),
  ];
  for (const el of candidates) {
    if (!isElementVisible(el)) continue;
    const text = extractCleanText(el);
    if (text && text.length >= 2 && text.length <= 100 && !/^(search|directory|menu|results|profile)$/i.test(text)) {
      return text;
    }
  }
  return '';
}

function extractOverrides(
  doc: Document,
  root: Element,
  profile?: SiteProfile
): Partial<DoctorCoreFields> {
  const result: Partial<DoctorCoreFields> = {};
  if (!profile?.enabled || !profile.fieldOverrides) return result;
  for (const field of CORE_FIELDS) {
    const sel = profile.fieldOverrides[field]?.trim();
    if (!sel) continue;
    const matched = queryAllDeep(root, sel)[0] ?? queryAllDeep(doc, sel)[0];
    if (matched) {
      const val = extractCleanText(matched, true);
      if (val) result[field] = val;
    }
  }
  return result;
}

function mergeKvArrays(target: KvPair[], incoming: KvPair[]): void {
  const seen = new Set(target.map((p) => `${p.label.toLowerCase()}::${p.value.toLowerCase()}`));
  for (const p of incoming) {
    const key = `${p.label.toLowerCase()}::${p.value.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      target.push(p);
    }
  }
}

export async function extractDetailAcrossTabs(
  doc: Document,
  explicitRoot?: Element,
  profile?: SiteProfile
): Promise<ExtractedDetailPayload> {
  const root = explicitRoot ?? findDetailRoot(doc, profile);
  const allPairs: KvPair[] = [];

  // Step A: Extract from visible detail DOM AND any already-present hidden tab panels
  mergeKvArrays(allPairs, extractKeyValuePairs(root, { includeHidden: true }));

  // Step B: Discover and click safe inner tabs matching education/license/contact keywords
  // (Only when operating on a full detail view or modal, bounded to 5 clicks)
  const visitedTabs = new Set<string>();
  const initialTabTriggers = Array.from(root.querySelectorAll(TAB_TRIGGER_SELECTOR));
  let clickedCount = 0;

  for (const tabEl of initialTabTriggers) {
    if (clickedCount >= 5) break;
    const label = extractCleanText(tabEl);
    if (!label || visitedTabs.has(label.toLowerCase())) continue;
    if (!isSafeInnerTab(tabEl, doc.location?.href ?? '')) continue;

    const alreadyActive =
      tabEl.getAttribute('aria-selected') === 'true' ||
      tabEl.classList.contains('active') ||
      tabEl.classList.contains('current');
    visitedTabs.add(label.toLowerCase());
    if (alreadyActive) continue;

    if (tabEl instanceof HTMLElement) {
      clickedCount++;
      tabEl.click();
      await waitForDomStability(doc, { quietMs: 220, timeoutMs: 2200, target: root });
      mergeKvArrays(allPairs, extractKeyValuePairs(root, { includeHidden: true }));
    }
  }

  const fullText = extractCleanText(root, true);
  const emails = extractEmailsFromText(fullText);
  // Also include mailto links gathered in KV pairs
  for (const p of allPairs) {
    if (p.label.toLowerCase() === 'email') {
      for (const e of extractEmailsFromText(p.value)) {
        if (!emails.some((ex) => ex.toLowerCase() === e.toLowerCase())) emails.push(e);
      }
    }
  }

  // Extract fallback phones only from non-fax KV lines or tel: pairs
  const phones: string[] = [];
  for (const p of allPairs) {
    if (p.label.toLowerCase() === 'phone') {
      for (const ph of extractPhonesFromText(p.value)) {
        if (!phones.includes(ph)) phones.push(ph);
      }
    }
  }

  return {
    url: doc.location?.href ?? '',
    headingName: findHeadingName(root, doc),
    pairs: allPairs,
    emails,
    phones,
    overrideValues: extractOverrides(doc, root, profile),
  };
}
