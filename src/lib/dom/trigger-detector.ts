import type { DetailMode, SiteProfile } from '../types/profile';
import { extractCleanText, queryAllDeep } from './traverse';

export interface TriggerInfo {
  element: Element;
  kind: 'background-tab' | 'interactive';
  preferredMode: DetailMode;
  profileUrl: string;
}

const IGNORED_LINK_RE = /^(mailto:|tel:|sms:|fax:|#?$)/i;
const IGNORED_ACTION_TEXT_RE = /\b(map|directions|print|share|save|bookmark|email|call)\b/i;

function resolveHref(rawHref: string, baseUrl: string): string {
  const trimmed = rawHref.trim();
  if (!trimmed || trimmed === '#' || /^javascript:/i.test(trimmed)) return '';
  if (IGNORED_LINK_RE.test(trimmed)) return '';
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return '';
    // If href only changes hash on same page without SPA view route? Keep SPA hash URLs as interactive!
    if (trimmed.startsWith('#')) return '';
    return resolved.href;
  } catch {
    return '';
  }
}

function isSpaHashHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  return trimmed.startsWith('#/') || trimmed.startsWith('#!/');
}

function scoreTriggerElement(el: Element, item: Element, baseUrl: string): number {
  const text = extractCleanText(el);
  if (IGNORED_ACTION_TEXT_RE.test(text) && text.length < 25) return -50;

  if (el.tagName === 'A') {
    const rawHref = (el.getAttribute('href') ?? '').trim();
    if (/^(mailto:|tel:)/i.test(rawHref)) return -100;
  }

  let score = 10;
  const cls = typeof el.className === 'string' ? el.className : '';
  if (/\b(name|title|physician|doctor|practitioner|profile|detail)\b/i.test(cls)) score += 25;
  if (el.closest('h1, h2, h3, h4, h5, h6')) score += 25;
  if (el.closest('td:first-child, [role="cell"]:first-child, [role="gridcell"]:first-child')) score += 18;
  if (el.hasAttribute('ng-click') || el.hasAttribute('onclick')) score += 12;

  if (el.tagName === 'A') {
    const rawHref = (el.getAttribute('href') ?? '').trim();
    const resolved = resolveHref(rawHref, baseUrl);
    if (resolved && resolved !== baseUrl) score += 15;
  }

  // Prefer triggers with reasonable name-like text over generic "View" buttons if both exist
  if (text.length >= 4 && text.length <= 80) score += 10;
  if (/^(view|details|profile|more|open|select)$/i.test(text)) score += 5;

  // Penalize secondary sibling links further down the card
  const firstChild = item.firstElementChild;
  if (firstChild && firstChild.contains(el)) score += 5;

  return score;
}

export function findItemTrigger(
  item: Element,
  baseUrl: string,
  profile?: SiteProfile
): TriggerInfo | null {
  let chosen: Element | null = null;

  if (profile?.enabled && profile.triggerSelector?.trim()) {
    const sel = profile.triggerSelector.trim();
    if (sel === ':self') {
      chosen = item;
    } else {
      chosen = queryAllDeep(item, sel)[0] ?? item.querySelector(sel);
    }
  } else {
    // Handle <dl> directory items where the item itself is <dt> or wraps the link
    const candidates: Element[] = Array.from(
      item.querySelectorAll('a, button, [role="button"], [onclick], [ng-click], [data-href]')
    );

    if (candidates.length === 0) {
      if (
        item.matches('a, button, [role="button"], [onclick], [ng-click]') ||
        item.getAttribute('tabindex') === '0'
      ) {
        chosen = item;
      } else {
        return null;
      }
    } else {
      const scored = candidates
        .map((el) => ({ el, score: scoreTriggerElement(el, item, baseUrl) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score);
      chosen = scored[0]?.el ?? null;
    }
  }

  if (!chosen) return null;

  const rawHref = chosen.tagName === 'A' ? (chosen.getAttribute('href') ?? '').trim() : '';
  const dataHref = chosen.getAttribute('data-href')?.trim() ?? '';
  const resolved = resolveHref(rawHref || dataHref, baseUrl);
  const preferredMode = profile?.enabled ? profile.detailMode : 'auto';

  // If explicitly overridden by Site Profile
  if (preferredMode === 'background-tab' && resolved) {
    return {
      element: chosen,
      kind: 'background-tab',
      preferredMode,
      profileUrl: resolved,
    };
  }

  if (
    preferredMode === 'modal' ||
    preferredMode === 'spa-route' ||
    preferredMode === 'spawned-tab' ||
    preferredMode === 'postback'
  ) {
    return {
      element: chosen,
      kind: 'interactive',
      preferredMode,
      profileUrl: resolved || (isSpaHashHref(rawHref) ? new URL(rawHref, baseUrl).href : ''),
    };
  }

  // Auto mode classification:
  // If <a href> points to a real navigable HTTP/HTTPS page without onclick/ng-click hijack and not a hash-bang SPA route
  const hasJsIntercept =
    chosen.hasAttribute('ng-click') ||
    chosen.hasAttribute('data-toggle') ||
    chosen.hasAttribute('data-bs-toggle') ||
    /^__doPostBack/i.test(rawHref);

  if (resolved && !hasJsIntercept && !isSpaHashHref(rawHref)) {
    return {
      element: chosen,
      kind: 'background-tab',
      preferredMode: 'auto',
      profileUrl: resolved,
    };
  }

  return {
    element: chosen,
    kind: 'interactive',
    preferredMode: 'auto',
    profileUrl: resolved || (isSpaHashHref(rawHref) ? new URL(rawHref, baseUrl).href : ''),
  };
}
