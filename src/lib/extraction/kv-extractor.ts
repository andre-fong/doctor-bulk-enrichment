import { extractCleanText, isElementVisible, isIconFontElement } from '../dom/traverse';
import type { KvPair } from '../types/messages';
import { isFaxLabel, mapLabelToCoreField, normalizeLabel } from './synonyms';

const VALUE_SEPARATOR_SKIP_RE = /^(sep|separator|divider|icon)$/i;
const GENERIC_TRIGGER_RE =
  /^(?:view|see|show|open|read|more|details?|profile|view\s+profile|view\s+details|full\s+profile|more\s+info(?:rmation)?|learn\s+more|select|click\s+here|voir(?:\s+le)?\s+profil|d[ée]tails|profil\s+ansehen|mehr\s+infos?|dettagli|vedi\s+profilo|vis\s+profil|se\s+profil|n[äa]yt[äa]\s+profiili)$/i;
const META_NOISE_CLASS_RE =
  /\b(badge|tag|pill|status|subtitle|sub-title|specialty|specialties|department|position|title|role|credentials?|location|address|meta|phone|email|cpso|license|distance|rating|accepting|new-patients|hidden|sr-only|visually-hidden)\b/i;
const PRIMARY_LINE_BLOCK_TAGS = new Set([
  'DIV',
  'P',
  'BR',
  'LI',
  'UL',
  'OL',
  'TR',
  'TD',
  'TH',
  'SECTION',
  'ARTICLE',
  'HEADER',
  'FOOTER',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HR',
  'DL',
  'DT',
  'DD',
  'TABLE',
  'BLOCKQUOTE',
]);
const SKIP_INLINE_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG']);

/**
 * Extracts only the primary first line/heading of text from an element without flattening
 * sibling block elements, line breaks, or nested metadata/specialty badges.
 */
export function extractPrimaryLineText(root: Element): string {
  const parts: string[] = [];
  const doc = root.ownerDocument;
  const view = doc?.defaultView;
  let done = false;

  const isElemHidden = (elem: Element): boolean => {
    if (elem.hasAttribute('hidden')) return true;
    const inline = elem.getAttribute('style') ?? '';
    if (/\bdisplay\s*:\s*none\b/i.test(inline) || /\bvisibility\s*:\s*hidden\b/i.test(inline)) {
      return true;
    }
    if (view && typeof view.getComputedStyle === 'function') {
      const st = view.getComputedStyle(elem);
      if (st.display === 'none' || st.visibility === 'hidden') return true;
    }
    return false;
  };

  const walk = (node: Node) => {
    if (done) return;

    if (node.nodeType === 3 /* TEXT_NODE */) {
      const raw = node.nodeValue ?? '';
      const lines = raw.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const piece = lines[i].replace(/\s+/g, ' ').trim();
        if (piece) {
          parts.push(piece);
        }
        if (i < lines.length - 1 && parts.length > 0) {
          done = true;
          return;
        }
      }
      return;
    }

    if (node.nodeType !== 1 /* ELEMENT_NODE */) return;
    const elem = node as Element;
    const tag = elem.tagName.toUpperCase();
    if (SKIP_INLINE_TAGS.has(tag)) return;
    if (isIconFontElement(elem, view)) return;

    if (elem !== root) {
      if (isElemHidden(elem)) return;
      const cls = typeof elem.className === 'string' ? elem.className : '';
      if (cls && META_NOISE_CLASS_RE.test(cls)) return;
      if (tag === 'BR') {
        if (parts.length > 0) done = true;
        return;
      }
      if (PRIMARY_LINE_BLOCK_TAGS.has(tag) && parts.length > 0) {
        done = true;
        return;
      }
    }

    if (elem.shadowRoot) {
      for (const child of elem.shadowRoot.childNodes) {
        walk(child);
        if (done) return;
      }
    }
    for (const child of elem.childNodes) {
      walk(child);
      if (done) return;
    }

    if (elem !== root && PRIMARY_LINE_BLOCK_TAGS.has(tag) && parts.length > 0) {
      done = true;
    }
  };

  walk(root);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function isPlausibleSummaryName(text: string): boolean {
  const t = text.trim();
  if (t.length < 2 || t.length > 80) return false;
  if (GENERIC_TRIGGER_RE.test(t)) return false;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return false;
  if (/^https?:\/\//i.test(t)) return false;
  if (/^[+\d\s().-]{7,}$/.test(t)) return false;
  return true;
}

function extractMultiOrSingleValue(el: Element, includeHidden: boolean): string {
  // Check for explicit discrete value items (like unityhealth span.terms > span.term or ul > li)
  const discreteChildren = Array.from(
    el.querySelectorAll(':scope > .term, :scope > .value, :scope > li')
  ).filter((c) => {
    const cls = typeof c.className === 'string' ? c.className : '';
    return !VALUE_SEPARATOR_SKIP_RE.test(cls);
  });

  if (discreteChildren.length > 1) {
    const parts = discreteChildren
      .map((c) => extractCleanText(c, includeHidden))
      .filter(Boolean);
    if (parts.length > 0) return parts.join('; ');
  }

  return extractCleanText(el, includeHidden);
}

function getControlOrElementText(el: Element, includeHidden: boolean): string {
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
    return (el as HTMLInputElement).value?.trim() ?? '';
  }
  if (el.tagName === 'SELECT') {
    const sel = el as HTMLSelectElement;
    return sel.selectedOptions[0]?.textContent?.trim() ?? '';
  }
  return extractMultiOrSingleValue(el, includeHidden);
}

function classifyIconElement(iconEl: Element): 'Phone' | 'Fax' | 'Email' | 'Location' | null {
  const meta = `${typeof iconEl.className === 'string' ? iconEl.className : ''} ${iconEl.getAttribute('aria-label') ?? ''} ${iconEl.getAttribute('title') ?? ''}`;
  if (!meta.trim()) return null;
  if (/\b(fax|printer|dashicons-printer|fa-fax|fa-print)\b/i.test(meta)) return 'Fax';
  if (/\b(phone|tel|call|dashicons-phone|fa-phone|icon-phone)\b/i.test(meta)) return 'Phone';
  if (/\b(email|mail|envelope|dashicons-email|dashicons-email-alt|fa-envelope)\b/i.test(meta)) return 'Email';
  if (/\b(location|map-marker|pin|hospital|building|dashicons-location|fa-map-marker|fa-hospital)\b/i.test(meta)) {
    return 'Location';
  }
  return null;
}

export function extractKeyValuePairs(
  root: Element | Document,
  options: { includeHidden?: boolean } = {}
): KvPair[] {
  const includeHidden = options.includeHidden ?? true;
  const pairs: KvPair[] = [];
  const seenPairs = new Set<string>();

  const pushPair = (label: string, value: string, source: KvPair['source']) => {
    const cleanLabel = label.replace(/\s+/g, ' ').replace(/[:：]+$/g, '').trim();
    const cleanValue = value.replace(/\s+/g, ' ').trim();
    if (!cleanLabel || !cleanValue || cleanLabel.length > 80) return;
    const key = `${cleanLabel.toLowerCase()}::${cleanValue.toLowerCase()}`;
    if (seenPairs.has(key)) return;
    seenPairs.add(key);
    pairs.push({ label: cleanLabel, value: cleanValue, source });
  };

  // 1. Table rows (th + td, or 2-cell td + td)
  for (const tr of root.querySelectorAll('tr')) {
    if (!includeHidden && !isElementVisible(tr, { allowHiddenTabPanel: true })) continue;
    const cells = Array.from(tr.children).filter((c) => c.tagName === 'TH' || c.tagName === 'TD');
    if (cells.length >= 2) {
      let consumedThPair = false;
      for (let i = 0; i < cells.length - 1; i++) {
        if (cells[i].tagName === 'TH' && cells[i + 1].tagName === 'TD') {
          pushPair(
            extractCleanText(cells[i], includeHidden),
            extractMultiOrSingleValue(cells[i + 1], includeHidden),
            'table'
          );
          consumedThPair = true;
          i++;
        }
      }
      if (!consumedThPair && cells.length === 2 && cells[0].tagName === 'TD' && cells[1].tagName === 'TD') {
        const lbl = extractCleanText(cells[0], includeHidden);
        const val = extractMultiOrSingleValue(cells[1], includeHidden);
        if (lbl.length <= 55 && val.length > 0 && !/@/.test(lbl)) {
          pushPair(lbl, val, 'table');
        }
      }
    }
  }

  // 2. Definition lists (<dl> -> <dt> / <dd>)
  for (const dl of root.querySelectorAll('dl')) {
    if (!includeHidden && !isElementVisible(dl, { allowHiddenTabPanel: true })) continue;
    const children = Array.from(dl.children);
    let currentLabel = '';
    const ddValues: string[] = [];
    const flushDl = () => {
      if (currentLabel && ddValues.length > 0) {
        pushPair(currentLabel, ddValues.join('; '), 'dl');
      }
      ddValues.length = 0;
    };
    for (const child of children) {
      if (child.tagName === 'DT') {
        flushDl();
        currentLabel = extractCleanText(child, includeHidden);
      } else if (child.tagName === 'DD' && currentLabel) {
        const v = extractMultiOrSingleValue(child, includeHidden);
        if (v) ddValues.push(v);
      }
    }
    flushDl();
  }

  // 3. <label> elements
  const ownerDoc = root instanceof Document ? root : root.ownerDocument;
  for (const labelEl of root.querySelectorAll('label')) {
    if (!includeHidden && !isElementVisible(labelEl, { allowHiddenTabPanel: true })) continue;
    const lbl = extractCleanText(labelEl, includeHidden);
    if (!lbl) continue;
    const forId = labelEl.getAttribute('for');
    if (forId && ownerDoc) {
      const target = ownerDoc.getElementById(forId);
      if (target) {
        pushPair(lbl, getControlOrElementText(target, includeHidden), 'label');
        continue;
      }
    }
    const next = labelEl.nextElementSibling;
    if (next) {
      pushPair(lbl, getControlOrElementText(next, includeHidden), 'label');
    }
  }

  // 4. Inline <strong> / <b> / .label / [class*="label"] + sibling or trailing text
  const labelNodes = root.querySelectorAll(
    'strong, b, .label, .field-label, [class*="label"]:not(label)'
  );
  for (const node of labelNodes) {
    if (!includeHidden && !isElementVisible(node, { allowHiddenTabPanel: true })) continue;
    // Skip if inside a 2-column form-group/row handled separately or inside a heading
    const lbl = extractCleanText(node, includeHidden);
    if (!lbl || lbl.length > 60) continue;

    // Look for explicit value sibling inside the same small field wrapper
    const parent = node.parentElement;
    if (!parent) continue;
    const nextEl = node.nextElementSibling;
    if (nextEl && !nextEl.matches('strong, b, .label, [class*="label"]')) {
      const val = extractMultiOrSingleValue(nextEl, includeHidden);
      if (val && val !== lbl) {
        pushPair(lbl, val, 'strong');
        continue;
      }
    }

    // Inline "<strong>Label:</strong> Value text" inside same parent
    if (parent.children.length <= 2 && parent.tagName !== 'BODY' && parent.tagName !== 'MAIN') {
      const parentText = extractCleanText(parent, includeHidden);
      if (parentText.startsWith(lbl)) {
        const rest = parentText.slice(lbl.length).replace(/^[:：\s-]+/, '').trim();
        if (rest && rest.length <= 300) {
          pushPair(lbl, rest, 'strong');
        }
      }
    }
  }

  // 5. Two-column grid/flex rows (Bootstrap form-group, Foundation row, generic 2-child field rows)
  const rowContainers = root.querySelectorAll(
    '.row, .form-group, .field, .meta, .detail-row, .profile-row, .method, .address, [class*="row"], [class*="field"]'
  );
  for (const row of rowContainers) {
    if (!includeHidden && !isElementVisible(row, { allowHiddenTabPanel: true })) continue;
    const kids = Array.from(row.children).filter(
      (c) => !['SCRIPT', 'STYLE'].includes(c.tagName.toUpperCase())
    );
    if (kids.length !== 2) continue;

    // Check if first child is an icon (like unityhealth.to div.method > div.icon + div.single-value)
    const iconType = classifyIconElement(kids[0]);
    if (iconType) {
      const val = extractMultiOrSingleValue(kids[1], includeHidden);
      if (val) pushPair(iconType, val, 'icon');
      continue;
    }

    const col1Text = extractCleanText(kids[0], includeHidden);
    const col2Text = extractMultiOrSingleValue(kids[1], includeHidden);
    if (
      col1Text.length >= 2 &&
      col1Text.length <= 60 &&
      col2Text.length > 0 &&
      col2Text.length <= 600 &&
      !kids[1].querySelector('table, dl, .row, .form-group')
    ) {
      pushPair(col1Text, col2Text, 'grid');
    }
  }

  // Also check generic 2-child <div> elements without explicit row classes
  for (const div of root.querySelectorAll('div')) {
    if (!includeHidden && !isElementVisible(div, { allowHiddenTabPanel: true })) continue;
    const kids = Array.from(div.children);
    if (kids.length !== 2) continue;
    if (kids[0].tagName === 'DIV' || kids[0].tagName === 'SPAN' || kids[0].tagName === 'P') {
      if (kids[0].children.length === 0 || (kids[0].children.length === 1 && kids[0].firstElementChild?.tagName.match(/^H[2-6]$/))) {
        const lbl = extractCleanText(kids[0], includeHidden);
        const val = extractMultiOrSingleValue(kids[1], includeHidden);
        if (
          lbl.length >= 2 &&
          lbl.length <= 50 &&
          val.length > 0 &&
          val.length <= 350 &&
          !kids[1].querySelector('div > div > div, table, dl') &&
          (/[:：]$/.test(lbl) || lbl.split(' ').length <= 4)
        ) {
          pushPair(lbl, val, 'grid');
        }
      }
    }
  }

  // 6. Stacked heading (h2-h6) + immediately following block (p, div, ul, span)
  for (const heading of root.querySelectorAll('h2, h3, h4, h5, h6')) {
    if (!includeHidden && !isElementVisible(heading, { allowHiddenTabPanel: true })) continue;
    const lbl = extractCleanText(heading, includeHidden);
    if (!lbl || lbl.length > 55) continue;
    const next = heading.nextElementSibling;
    if (!next || /^H[1-6]$/.test(next.tagName)) continue;
    if (next.querySelector('h1, h2, h3, h4, table, dl')) continue;
    const val = extractMultiOrSingleValue(next, includeHidden);
    if (val && val.length <= 400) {
      pushPair(lbl, val, 'heading');
    }
  }

  // 7. Standalone icon elements + semantic mailto/tel links
  for (const iconEl of root.querySelectorAll('[class*="icon" i], [class*="dashicons" i], [class*="fa-" i]')) {
    const iconType = classifyIconElement(iconEl);
    if (!iconType) continue;
    const parent = iconEl.parentElement;
    if (!parent) continue;
    const val = extractCleanText(parent, includeHidden);
    if (val && val.length <= 150) {
      pushPair(iconType, val, 'icon');
    }
  }

  for (const link of root.querySelectorAll('a[href^="mailto:"], a[href^="tel:"]')) {
    const href = link.getAttribute('href') ?? '';
    const parentText = link.parentElement ? extractCleanText(link.parentElement, includeHidden) : '';
    if (href.toLowerCase().startsWith('mailto:')) {
      const addr = href.slice(7).split('?')[0].trim();
      if (addr) pushPair('Email', addr, 'icon');
    } else if (href.toLowerCase().startsWith('tel:')) {
      const hasFaxParent =
        isFaxLabel(normalizeLabel(parentText)) ||
        Boolean(link.parentElement?.querySelector('[class*="fax" i], [class*="printer" i]'));
      if (!hasFaxParent) {
        const tel = extractCleanText(link, includeHidden) || href.slice(4).trim();
        if (tel) pushPair('Phone', tel, 'icon');
      }
    }
  }

  return pairs;
}

export function extractSummaryRowData(
  item: Element,
  tableHeaders: string[],
  triggerElement?: Element | null
): { pairs: KvPair[]; headingName: string } {
  const pairs: KvPair[] = [];

  // Map table cells against detected column headers
  if (
    (item.tagName === 'TR' || item.getAttribute('role') === 'row') &&
    tableHeaders.length > 0
  ) {
    const cells = Array.from(item.children).filter(
      (c) => c.tagName === 'TD' || c.tagName === 'TH' || c.getAttribute('role') === 'cell' || c.getAttribute('role') === 'gridcell'
    );
    for (let i = 0; i < Math.min(cells.length, tableHeaders.length); i++) {
      const header = tableHeaders[i].trim();
      if (!header) continue;
      let val = '';
      if (mapLabelToCoreField(header) === 'Name') {
        const inner = cells[i].querySelector('a, h1, h2, h3, h4, strong, .name, [class*="name" i]');
        const tight = inner ? extractPrimaryLineText(inner) : extractPrimaryLineText(cells[i]);
        val = isPlausibleSummaryName(tight) ? tight : extractCleanText(cells[i]);
      } else {
        val = extractCleanText(cells[i]);
      }
      if (val) {
        pairs.push({ label: header, value: val, source: 'summary' });
      }
    }
  }

  // Also extract any structured KV pairs inside cards/list items
  const innerPairs = extractKeyValuePairs(item, { includeHidden: false });
  for (const p of innerPairs) {
    pairs.push({ ...p, source: 'summary' });
  }

  // Resolve concise primary name in summary item without absorbing role/specialty noise
  let headingName = '';
  if (triggerElement && (triggerElement === item || item.contains(triggerElement))) {
    const narrow = triggerElement.querySelector(
      'h1, h2, h3, h4, .physician-name, .doctor-name, .provider-name, .name, strong'
    );
    const trigCandidate = narrow
      ? extractPrimaryLineText(narrow)
      : extractPrimaryLineText(triggerElement);
    if (isPlausibleSummaryName(trigCandidate)) {
      headingName = trigCandidate;
    }
  }

  if (!headingName) {
    const summaryNameSelectors = [
      'h1 a',
      'h2 a',
      'h3 a',
      'h4 a',
      'h1',
      'h2',
      'h3',
      'h4',
      '.physician-name',
      '.doctor-name',
      '.provider-name',
      '.name a',
      '.name',
      '[class*="physician-name" i]',
      '[class*="doctor-name" i]',
      'td:first-child a',
      'td:first-child strong',
      'a',
      'strong',
    ];
    for (const sel of summaryNameSelectors) {
      for (const cand of item.querySelectorAll(sel)) {
        const text = extractPrimaryLineText(cand);
        if (isPlausibleSummaryName(text)) {
          headingName = text;
          break;
        }
      }
      if (headingName) break;
    }
  }

  if (!headingName) {
    const line = extractPrimaryLineText(item);
    headingName = isPlausibleSummaryName(line) ? line : extractCleanText(item).slice(0, 80);
  }

  return { pairs, headingName };
}
