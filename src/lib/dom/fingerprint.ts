import { extractCleanText } from './traverse';

export function hashString(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function normalizeProfileUrl(urlString: string): string {
  if (!urlString) return '';
  try {
    const u = new URL(urlString);
    const pathname = u.pathname.replace(/\/+$/, '') || '/';
    return `${u.origin}${pathname}${u.search}${u.hash}`.toLowerCase();
  } catch {
    return urlString.trim().toLowerCase();
  }
}

export function computeItemFingerprint(el: Element, triggerHref?: string): string {
  if (triggerHref && !triggerHref.startsWith('javascript:') && !triggerHref.endsWith('#')) {
    const normUrl = normalizeProfileUrl(triggerHref);
    if (normUrl) {
      return `url:${hashString(normUrl)}`;
    }
  }
  const text = extractCleanText(el).slice(0, 200).toLowerCase();
  return `txt:${hashString(text)}`;
}

export function computePageFingerprint(items: Element[], triggerHrefs?: Array<string | undefined>): string {
  if (items.length === 0) return 'empty:0';
  const fps = items.map((el, idx) => computeItemFingerprint(el, triggerHrefs?.[idx]));
  const sample =
    fps.length <= 6
      ? fps.join('|')
      : [fps[0], fps[1], fps[Math.floor(fps.length / 2)], fps[fps.length - 2], fps[fps.length - 1]].join('|');
  return `n=${items.length}:${hashString(sample)}:${hashString(fps.join(','))}`;
}
