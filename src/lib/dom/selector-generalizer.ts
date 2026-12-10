import { queryAllDeep } from './traverse';

const VOLATILE_CLASS_RE =
  /^(active|hover|focus|selected|open|show|visible|hidden|expanded|collapsed|visited|is-active|is-open|ng-scope|ng-binding|ng-isolate-scope|ng-enter|ng-leave|odd|even|first|last)$/i;

const VOLATILE_ID_RE =
  /([0-9a-f]{8}-[0-9a-f]{4}|_\d+$|-\d+$|^\d+|ctl\d+_|ember\d+|react-)/i;

function cssEscapeIdent(ident: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(ident);
  }
  return ident.replace(/([^\w-])/g, '\\$1');
}

function getCleanClasses(el: Element): string[] {
  if (typeof el.className !== 'string') return [];
  return el.className
    .split(/\s+/)
    .map((c) => c.trim())
    .filter((c) => c && !VOLATILE_CLASS_RE.test(c) && !/\d{4,}/.test(c) && !/^mde-/.test(c));
}

function isStableId(id: string | null | undefined): id is string {
  if (!id) return false;
  if (VOLATILE_ID_RE.test(id)) return false;
  return /^[a-zA-Z][\w-]{1,40}$/.test(id);
}

function elementSegment(el: Element, sharedClasses?: string[]): string {
  const tag = el.tagName.toLowerCase();
  const classes = sharedClasses ?? getCleanClasses(el);
  if (classes.length > 0) {
    return `${tag}.${classes.slice(0, 2).map(cssEscapeIdent).join('.')}`;
  }
  return tag;
}

function getAncestors(el: Element): Element[] {
  const chain: Element[] = [];
  let cur: Element | null = el;
  while (cur && cur.tagName !== 'HTML') {
    chain.unshift(cur);
    cur = cur.parentElement;
  }
  return chain;
}

export function generalizeSingleSelector(el: Element, doc: Document): string {
  if (isStableId(el.id)) {
    const idSel = `#${cssEscapeIdent(el.id)}`;
    if (queryAllDeep(doc, idSel).length === 1) return idSel;
  }

  const rel = el.getAttribute('rel');
  if (rel === 'next') {
    const relSel = `${el.tagName.toLowerCase()}[rel="next"]`;
    if (queryAllDeep(doc, relSel).length >= 1) return relSel;
  }

  const classes = getCleanClasses(el);
  if (classes.length > 0) {
    const classSel = `${el.tagName.toLowerCase()}.${classes.slice(0, 3).map(cssEscapeIdent).join('.')}`;
    const matches = queryAllDeep(doc, classSel);
    if (matches.length === 1 && matches[0] === el) return classSel;
  }

  // Build shortest unique path from nearest stable ancestor
  const chain = getAncestors(el);
  const parts: string[] = [];
  for (let i = chain.length - 1; i >= 0; i--) {
    const node = chain[i];
    if (i < chain.length - 1 && isStableId(node.id)) {
      parts.unshift(`#${cssEscapeIdent(node.id)}`);
      const candidate = parts.join(' > ');
      if (queryAllDeep(doc, candidate).length === 1) return candidate;
      break;
    }
    const seg = elementSegment(node);
    const parent = node.parentElement;
    if (parent && i === chain.length - 1) {
      const sameTagSiblings = Array.from(parent.children).filter(
        (c) => c.tagName === node.tagName
      );
      if (sameTagSiblings.length > 1 && queryAllDeep(doc, seg).length > 1) {
        const idx = sameTagSiblings.indexOf(node) + 1;
        parts.unshift(`${seg}:nth-of-type(${idx})`);
      } else {
        parts.unshift(seg);
      }
    } else {
      parts.unshift(seg);
    }

    const candidate = parts.join(' > ');
    if (queryAllDeep(doc, candidate).length === 1) return candidate;
  }

  return parts.join(' > ');
}

export function generalizeSelectorFromClicks(
  elements: Element[],
  doc: Document
): { selector: string; matchCount: number } {
  const unique = Array.from(new Set(elements));
  if (unique.length === 0) return { selector: '', matchCount: 0 };
  if (unique.length === 1) {
    const el = unique[0];
    const classes = getCleanClasses(el);
    // For single-click repeating item hint, try class-based selector first if it matches >= 2 items
    if (classes.length > 0) {
      const parent = el.parentElement;
      const anchor =
        parent && isStableId(parent.id)
          ? `#${cssEscapeIdent(parent.id)} > `
          : parent && getCleanClasses(parent).length > 0
            ? `${elementSegment(parent)} > `
            : '';
      const candidate = `${anchor}${elementSegment(el, classes)}`;
      const matched = queryAllDeep(doc, candidate);
      if (matched.length >= 2 && matched.includes(el)) {
        return { selector: candidate, matchCount: matched.length };
      }
    }
    // Fallback to parent > tag if parent has repeating children of same tag
    const parent = el.parentElement;
    if (parent) {
      const parentPrefix = isStableId(parent.id)
        ? `#${cssEscapeIdent(parent.id)}`
        : elementSegment(parent);
      const candidate = `${parentPrefix} > ${el.tagName.toLowerCase()}`;
      const matched = queryAllDeep(doc, candidate);
      if (matched.length >= 2 && matched.includes(el)) {
        return { selector: candidate, matchCount: matched.length };
      }
    }
    const exact = generalizeSingleSelector(el, doc);
    return { selector: exact, matchCount: queryAllDeep(doc, exact).length };
  }

  // Two or more clicked elements: compute lowest common ancestor & shared repeating path
  const chains = unique.map(getAncestors);
  const minLen = Math.min(...chains.map((c) => c.length));

  let lcaIndex = -1;
  for (let i = 0; i < minLen; i++) {
    if (chains.every((c) => c[i] === chains[0][i])) {
      lcaIndex = i;
    } else {
      break;
    }
  }

  // Find shared classes at the item level (last element in each chain)
  const itemClassSets = unique.map((el) => new Set(getCleanClasses(el)));
  const sharedItemClasses = Array.from(itemClassSets[0]).filter((c) =>
    itemClassSets.every((s) => s.has(c))
  );
  const itemTag = unique.every((el) => el.tagName === unique[0].tagName)
    ? unique[0].tagName.toLowerCase()
    : '*';

  const leafSeg =
    sharedItemClasses.length > 0
      ? `${itemTag}.${sharedItemClasses.slice(0, 2).map(cssEscapeIdent).join('.')}`
      : itemTag;

  if (lcaIndex >= 0) {
    const lca = chains[0][lcaIndex];
    const lcaPrefix = isStableId(lca.id)
      ? `#${cssEscapeIdent(lca.id)}`
      : elementSegment(lca);

    // Check if items are direct children of LCA (very common for table tbody, ul, card grid)
    const direct = `${lcaPrefix} > ${leafSeg}`;
    const directMatches = queryAllDeep(doc, direct);
    if (unique.every((el) => directMatches.includes(el)) && directMatches.length >= unique.length) {
      return { selector: direct, matchCount: directMatches.length };
    }

    // Descendant under LCA
    const desc = `${lcaPrefix} ${leafSeg}`;
    const descMatches = queryAllDeep(doc, desc);
    if (unique.every((el) => descMatches.includes(el)) && descMatches.length >= unique.length) {
      return { selector: desc, matchCount: descMatches.length };
    }
  }

  const globalMatches = queryAllDeep(doc, leafSeg);
  if (unique.every((el) => globalMatches.includes(el))) {
    return { selector: leafSeg, matchCount: globalMatches.length };
  }

  // Last resort: union of single selectors
  const union = unique.map((el) => generalizeSingleSelector(el, doc)).join(', ');
  return { selector: union, matchCount: queryAllDeep(doc, union).length };
}

export function generalizeRelativeSelector(item: Element, target: Element): string {
  if (item === target) return ':self';
  const parts: string[] = [];
  let cur: Element | null = target;
  while (cur && cur !== item) {
    const classes = getCleanClasses(cur);
    const seg =
      classes.length > 0
        ? `${cur.tagName.toLowerCase()}.${classes.slice(0, 2).map(cssEscapeIdent).join('.')}`
        : cur.tagName.toLowerCase();
    parts.unshift(seg);
    cur = cur.parentElement;
  }
  const full = parts.join(' > ');
  if (full && item.querySelectorAll(full).length === 1) return full;

  // Try shortest tail selector inside item
  for (let i = parts.length - 1; i >= 0; i--) {
    const tail = parts.slice(i).join(' > ');
    if (item.querySelector(tail) === target) return tail;
  }
  return full || target.tagName.toLowerCase();
}
