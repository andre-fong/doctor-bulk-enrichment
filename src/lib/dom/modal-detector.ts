import { extractCleanText, isElementVisible } from './traverse';
import { waitForCondition } from './stability';

const OVERLAY_SELECTOR = [
  '[role="dialog"]',
  '[aria-modal="true"]',
  'dialog[open]',
  '.modal.show',
  '.modal.open',
  '.modal.in',
  '.modal.is-active',
  '.drawer.open',
  '.drawer.show',
  '.offcanvas.show',
  '[data-modal-open="true"]',
].join(', ');

const CLOSE_BTN_SELECTORS = [
  '[aria-label*="close" i]',
  '[title*="close" i]',
  '[data-dismiss="modal"]',
  '[data-bs-dismiss="modal"]',
  '.modal-close',
  '.close-modal',
  'button.close',
  '.btn-close',
].join(', ');

const CLOSE_TEXT_RE = /^(×|x|close|fermer|schließen|chiudi|luk|lukk|stäng|sulje)$/i;

export interface OverlaySnapshot {
  overlays: Set<Element>;
  expandedControls: Map<Element, string | null>;
}

export function snapshotOpenOverlays(doc: Document): OverlaySnapshot {
  const overlays = new Set<Element>();
  for (const el of doc.querySelectorAll(OVERLAY_SELECTOR)) {
    if (isElementVisible(el)) overlays.add(el);
  }
  const expandedControls = new Map<Element, string | null>();
  for (const el of doc.querySelectorAll('[aria-expanded]')) {
    expandedControls.set(el, el.getAttribute('aria-expanded'));
  }
  return { overlays, expandedControls };
}

export function findNewlyOpenedOverlay(
  doc: Document,
  before: OverlaySnapshot,
  triggerEl?: Element
): { overlay: Element; kind: 'modal' | 'accordion' } | null {
  // 1. Check visible dialog/modal overlays not visible before
  const candidates = Array.from(doc.querySelectorAll(OVERLAY_SELECTOR)).filter(
    (el) => isElementVisible(el) && !before.overlays.has(el) && extractCleanText(el).length > 5
  );
  if (candidates.length > 0) {
    // Prefer the most recently added / innermost or largest dialog
    return { overlay: candidates[candidates.length - 1], kind: 'modal' };
  }

  // 2. Check expanded accordion panels
  for (const el of doc.querySelectorAll('[aria-expanded="true"]')) {
    if (before.expandedControls.get(el) !== 'true') {
      const controlsId = el.getAttribute('aria-controls');
      if (controlsId) {
        const panel = doc.getElementById(controlsId);
        if (panel && isElementVisible(panel)) {
          return { overlay: panel, kind: 'accordion' };
        }
      }
      if (el.nextElementSibling && isElementVisible(el.nextElementSibling)) {
        return { overlay: el.nextElementSibling, kind: 'accordion' };
      }
    }
  }

  // 3. Accordion sibling panel inside the same item if triggerEl expanded something
  if (triggerEl) {
    const parentItem = triggerEl.closest('li, tr, div, article, section');
    if (parentItem) {
      const panel = parentItem.querySelector(
        '.accordion-content.open, .accordion-panel.open, .collapse.show, [data-expanded-panel="true"]'
      );
      if (panel && isElementVisible(panel) && !before.overlays.has(panel)) {
        return { overlay: panel, kind: 'accordion' };
      }
    }
  }

  return null;
}

export async function closeOverlay(
  doc: Document,
  overlay: Element,
  kind: 'modal' | 'accordion',
  triggerEl?: Element
): Promise<void> {
  if (kind === 'accordion' && triggerEl instanceof HTMLElement) {
    triggerEl.click();
    await waitForCondition(() => !isElementVisible(overlay), { timeoutMs: 1500 });
    return;
  }

  // Try close button inside overlay first, then document
  const closeCandidates = [
    ...Array.from(overlay.querySelectorAll(CLOSE_BTN_SELECTORS)),
    ...Array.from(overlay.querySelectorAll('button, a')).filter((btn) =>
      CLOSE_TEXT_RE.test(extractCleanText(btn))
    ),
  ];

  for (const btn of closeCandidates) {
    if (isElementVisible(btn) && btn instanceof HTMLElement) {
      btn.click();
      const closed = await waitForCondition(
        () => !overlay.isConnected || !isElementVisible(overlay),
        { timeoutMs: 2000 }
      );
      if (closed) return;
    }
  }

  // Fallback: Escape key on document & overlay
  const escapeInit: KeyboardEventInit = { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true };
  overlay.dispatchEvent(new KeyboardEvent('keydown', escapeInit));
  doc.dispatchEvent(new KeyboardEvent('keydown', escapeInit));

  await waitForCondition(
    () => !overlay.isConnected || !isElementVisible(overlay),
    { timeoutMs: 1500 }
  );
}
