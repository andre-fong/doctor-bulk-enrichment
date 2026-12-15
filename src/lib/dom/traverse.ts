function isDocumentNode(node: Node): node is Document {
  return node.nodeType === 9;
}

function isShadowRootNode(node: Node): node is ShadowRoot {
  return node.nodeType === 11 && 'host' in node;
}

function isElementNode(node: Node): node is Element {
  return node.nodeType === 1;
}

export function getRootDocumentsAndShadows(
  root: Document | ShadowRoot | Element
): Array<Document | ShadowRoot> {
  const roots: Array<Document | ShadowRoot> = [];
  const visited = new Set<object>();

  const walk = (node: Document | ShadowRoot | Element) => {
    if (visited.has(node)) return;
    visited.add(node);

    if (isDocumentNode(node) || isShadowRootNode(node)) {
      roots.push(node);
    }

    const scope: ParentNode = node;
    const allElements = scope.querySelectorAll('*');
    for (const el of allElements) {
      if (el.shadowRoot && !visited.has(el.shadowRoot)) {
        walk(el.shadowRoot);
      }
      if (el.tagName === 'IFRAME') {
        try {
          const iframeDoc = (el as HTMLIFrameElement).contentDocument;
          if (iframeDoc && !visited.has(iframeDoc)) {
            walk(iframeDoc);
          }
        } catch {
          // Cross-origin iframe; ignore safely
        }
      }
    }
  };

  if (isDocumentNode(root) || isShadowRootNode(root)) {
    walk(root);
  } else {
    if (root.shadowRoot) walk(root.shadowRoot);
    walk(root);
  }

  return roots;
}

export function queryAllDeep(
  root: Document | ShadowRoot | Element,
  selector: string
): Element[] {
  const trimmed = selector.trim();
  if (!trimmed) return [];

  // Support explicit >>> shadow-piercing chains
  if (trimmed.includes('>>>')) {
    const parts = trimmed
      .split('>>>')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return [];
    let currentNodes: Array<Document | ShadowRoot | Element> = [root];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const nextMatches: Element[] = [];
      for (const node of currentNodes) {
        try {
          const found = Array.from(node.querySelectorAll(part));
          for (const el of found) {
            if (i < parts.length - 1) {
              if (el.shadowRoot) nextMatches.push(el.shadowRoot as unknown as Element);
              else nextMatches.push(el);
            } else {
              nextMatches.push(el);
            }
          }
        } catch {
          return [];
        }
      }
      currentNodes = nextMatches;
    }
    return Array.from(new Set(currentNodes.filter((n): n is Element => isElementNode(n))));
  }

  const results: Element[] = [];
  const seen = new Set<Element>();

  const collectFromScope = (scope: Document | ShadowRoot | Element) => {
    try {
      const matches = scope.querySelectorAll(trimmed);
      for (const el of matches) {
        if (!seen.has(el)) {
          seen.add(el);
          results.push(el);
        }
      }
    } catch {
      // Invalid CSS selector
      return;
    }
  };

  if (isElementNode(root)) {
    collectFromScope(root);
    if (root.shadowRoot) {
      for (const r of getRootDocumentsAndShadows(root.shadowRoot)) {
        collectFromScope(r);
      }
    }
    const iframes = root.querySelectorAll('iframe');
    for (const iframe of iframes) {
      try {
        const doc = (iframe as HTMLIFrameElement).contentDocument;
        if (doc) {
          for (const r of getRootDocumentsAndShadows(doc)) {
            collectFromScope(r);
          }
        }
      } catch {
        // Cross-origin iframe
      }
    }
  } else {
    for (const r of getRootDocumentsAndShadows(root)) {
      collectFromScope(r);
    }
  }

  return results;
}

export function getParentAcrossShadow(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  if (root && isShadowRootNode(root)) {
    return root.host;
  }
  return null;
}

export function isElementVisible(
  el: Element,
  options: { allowHiddenTabPanel?: boolean } = {}
): boolean {
  const doc = el.ownerDocument;
  const view = doc?.defaultView;
  const hasRealLayout =
    typeof doc?.documentElement?.getBoundingClientRect === 'function' &&
    doc.documentElement.getBoundingClientRect().height > 0;

  let cur: Element | null = el;
  while (cur) {
    if (cur.hasAttribute('hidden')) return false;
    const ariaHidden = cur.getAttribute('aria-hidden');
    if (ariaHidden === 'true') {
      const isTabPanel =
        options.allowHiddenTabPanel &&
        (cur.getAttribute('role') === 'tabpanel' ||
          cur.classList.contains('tabContent') ||
          cur.classList.contains('tab-pane'));
      if (!isTabPanel) return false;
    }

    const inlineStyle = cur.getAttribute('style') ?? '';
    if (/\bdisplay\s*:\s*none\b/i.test(inlineStyle)) return false;
    if (/\bvisibility\s*:\s*hidden\b/i.test(inlineStyle)) return false;

    if (view && typeof view.getComputedStyle === 'function') {
      const style = view.getComputedStyle(cur);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      if (style.opacity === '0' && cur === el) return false;
    }

    cur = getParentAcrossShadow(cur);
  }

  if (hasRealLayout && typeof el.getBoundingClientRect === 'function') {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0 && el.getClientRects().length === 0) {
      return false;
    }
  }

  return true;
}

const EXCLUDED_TAG_NAMES = new Set(['HEADER', 'NAV', 'FOOTER', 'ASIDE', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
const EXCLUDED_ROLES = new Set(['navigation', 'banner', 'contentinfo', 'menubar', 'menu']);
const EXCLUDED_TOKEN_RE = /\b(navbar|nav-bar|top-nav|main-nav|site-header|site-footer|breadcrumb|breadcrumbs|cookie-banner|filter-sidebar|facet-sidebar)\b/i;

export function isInExcludedChrome(el: Element): boolean {
  let cur: Element | null = el;
  while (cur) {
    const tag = cur.tagName?.toUpperCase();
    if (EXCLUDED_TAG_NAMES.has(tag)) return true;

    const role = cur.getAttribute('role')?.toLowerCase() ?? '';
    if (EXCLUDED_ROLES.has(role)) return true;

    const classAndId = `${typeof cur.className === 'string' ? cur.className : ''} ${cur.id ?? ''}`;
    if (EXCLUDED_TOKEN_RE.test(classAndId)) return true;

    cur = getParentAcrossShadow(cur);
  }
  return false;
}

const SKIP_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG']);
const ICON_FONT_TAGS = new Set(['MAT-ICON', 'MD-ICON', 'V-ICON', 'Q-ICON']);
const ICON_FONT_CLASS_RE =
  /(?:^|\s)(?:material-icons(?:-(?:outlined|round|sharp|two-tone))?|material-symbols(?:-(?:outlined|rounded|sharp))?|mat-icon|v-icon|q-icon)(?=\s|$)/i;
const ICON_FONT_FAMILY_RE =
  /^(?:material\s+(?:icons|symbols)(?:\s+(?:outlined|round|rounded|sharp|two\s*tone))?|google\s+symbols|font\s*awesome(?:\s+\d+)?(?:\s+(?:free|pro|brands|solid|regular|duotone|sharp))?|icomoon|glyphicons(?:\s+halflings)?|dashicons|ionicons|bootstrap-icons|remixicon|tabler-icons|boxicons|feather)$/i;

export function isIconFontElement(
  elem: Element,
  view?: Window | null,
  computedStyle?: CSSStyleDeclaration | null
): boolean {
  if (ICON_FONT_TAGS.has(elem.tagName.toUpperCase())) return true;
  const cls = elem.getAttribute('class');
  if (cls && ICON_FONT_CLASS_RE.test(cls)) return true;
  if (elem.childElementCount === 0) {
    const style =
      computedStyle ??
      (view && typeof view.getComputedStyle === 'function' ? view.getComputedStyle(elem) : null);
    const rawFont = style?.fontFamily;
    if (rawFont) {
      const primary = rawFont.split(',')[0]?.trim().replace(/^["']|["']$/g, '').trim() ?? '';
      if (primary && ICON_FONT_FAMILY_RE.test(primary)) return true;
    }
  }
  return false;
}

export function extractCleanText(el: Element, includeHidden = false): string {
  const parts: string[] = [];
  const doc = el.ownerDocument;
  const view = doc?.defaultView;

  const walk = (node: Node) => {
    if (node.nodeType === 3 /* TEXT_NODE */) {
      const val = node.nodeValue?.trim();
      if (val) parts.push(val);
      return;
    }
    if (node.nodeType !== 1 /* ELEMENT_NODE */) return;
    const elem = node as Element;
    if (SKIP_TEXT_TAGS.has(elem.tagName.toUpperCase())) return;
    if (isIconFontElement(elem, null)) return;

    let computedStyle: CSSStyleDeclaration | null = null;
    if (view && typeof view.getComputedStyle === 'function' && (!includeHidden || elem.childElementCount === 0)) {
      computedStyle = view.getComputedStyle(elem);
    }

    if (!includeHidden) {
      if (elem.hasAttribute('hidden')) return;
      const inline = elem.getAttribute('style') ?? '';
      if (/\bdisplay\s*:\s*none\b/i.test(inline) || /\bvisibility\s*:\s*hidden\b/i.test(inline)) {
        return;
      }
      if (computedStyle && (computedStyle.display === 'none' || computedStyle.visibility === 'hidden')) {
        return;
      }
    }

    if (isIconFontElement(elem, view, computedStyle)) return;

    if (elem.shadowRoot) {
      for (const child of elem.shadowRoot.childNodes) {
        walk(child);
      }
    }
    for (const child of elem.childNodes) {
      walk(child);
    }
  };

  walk(el);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}
