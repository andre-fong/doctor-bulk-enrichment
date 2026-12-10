import { defineContentScript } from 'wxt/sandbox';
import { browser } from 'wxt/browser';
import { computeItemFingerprint, computePageFingerprint } from '../lib/dom/fingerprint';
import { closeOverlay, findNewlyOpenedOverlay, snapshotOpenOverlays } from '../lib/dom/modal-detector';
import { detectPaginationControl } from '../lib/dom/pagination-detector';
import { waitForCondition, waitForDomStability } from '../lib/dom/stability';
import { detectSearchResults } from '../lib/dom/structure-detector';
import { extractCleanText, isElementVisible } from '../lib/dom/traverse';
import { findItemTrigger } from '../lib/dom/trigger-detector';
import { extractDetailAcrossTabs } from '../lib/extraction/detail-tabs';
import { mapKvPairsToFields } from '../lib/extraction/field-mapper';
import { extractSummaryRowData } from '../lib/extraction/kv-extractor';
import { extractEmailsFromText, extractPhonesFromText } from '../lib/extraction/patterns';
import { OverlayHighlighter } from '../lib/overlay/highlighter';
import { VisualElementPicker } from '../lib/overlay/picker';
import { detectBlockState } from '../lib/resilience/block-detector';
import type { PageDetectionSummary, PendingItem } from '../lib/types/job';
import type {
  AdvancePaginationResult,
  BgToContentMessage,
  ClickItemResult,
  ScanItemsResult,
} from '../lib/types/messages';
import type { SiteProfile } from '../lib/types/profile';

const BACK_CONTROL_RE =
  /^(back|back\s+to\s+(results|search|list|directory)|return\s+to\s+(results|search|list)|zurück|retour|indietro|tilbake|tillbaka|takaisin)$/i;

function safeClick(el: Element): void {
  if (typeof (el as HTMLElement).scrollIntoView === 'function') {
    (el as HTMLElement).scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
  }
  if (el instanceof HTMLElement) {
    el.click();
  } else {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  }
}

function findBackButton(doc: Document): Element | null {
  const candidates = doc.querySelectorAll('a, button, input[type="button"]');
  for (const el of candidates) {
    if (!isElementVisible(el)) continue;
    const text =
      el.tagName === 'INPUT'
        ? (el as HTMLInputElement).value?.trim() ?? ''
        : extractCleanText(el);
    if (BACK_CONTROL_RE.test(text)) {
      return el;
    }
  }
  return null;
}

async function performReturnToList(
  beforeUrl: string,
  profile?: SiteProfile
): Promise<boolean> {
  const backBtn = findBackButton(document);
  if (backBtn) {
    safeClick(backBtn);
  } else if (window.location.href !== beforeUrl) {
    window.history.back();
  }

  const restored = await waitForCondition(
    () => detectSearchResults(document, profile).items.length > 0,
    { intervalMs: 100, timeoutMs: 7000 }
  );
  if (restored) {
    await waitForDomStability(document, { quietMs: 250, timeoutMs: 4000 });
  }
  return restored;
}

function buildDetectionSummary(profile?: SiteProfile): {
  summary: PageDetectionSummary;
  detection: ReturnType<typeof detectSearchResults>;
  pagination: ReturnType<typeof detectPaginationControl>;
} {
  const blockDetected = detectBlockState(document, window.location.href);
  const detection = detectSearchResults(document, profile);
  const pagination = detectPaginationControl(document, profile);

  return {
    detection,
    pagination,
    summary: {
      url: window.location.href,
      containerType: detection.containerType,
      itemCount: detection.items.length,
      hasNext: pagination !== null,
      nextKind: pagination?.kind ?? 'none',
      nextLabel: pagination?.label ?? '',
      matchedProfileId: detection.usedProfile ? profile?.id : undefined,
      matchedProfileName: detection.usedProfile ? profile?.name : undefined,
      confidence: detection.confidence,
      blockDetected: blockDetected ?? undefined,
    },
  };
}

function buildScanResult(profile?: SiteProfile): ScanItemsResult {
  const { summary, detection } = buildDetectionSummary(profile);
  const baseUrl = window.location.href;
  const triggers = detection.items.map((item) => findItemTrigger(item, baseUrl, profile));
  const triggerHrefs = triggers.map((t) => t?.profileUrl);
  const pageFingerprint = computePageFingerprint(detection.items, triggerHrefs);

  const items: PendingItem[] = detection.items.map((item, idx) => {
    const trigger = triggers[idx];
    const fp = computeItemFingerprint(item, trigger?.profileUrl);
    const { pairs, headingName } = extractSummaryRowData(item, detection.tableHeaders);
    const itemText = extractCleanText(item);
    const mapped = mapKvPairsToFields({
      pairs,
      fallbackName: headingName,
    });

    const summaryEmails = extractEmailsFromText(itemText);
    const summaryPhones = mapped.core['Phone number']
      ? [mapped.core['Phone number']]
      : extractPhonesFromText(itemText);

    return {
      fingerprint: fp,
      summaryData: mapped.core,
      summaryUnmapped: mapped.unmappedFields,
      summaryEmails,
      summaryPhones,
      profileUrl: trigger?.profileUrl ?? '',
      sourcePageUrl: baseUrl,
      triggerKind: trigger?.kind ?? 'interactive',
      preferredMode: trigger?.preferredMode ?? (profile?.enabled ? profile.detailMode : 'auto'),
      indexOnPage: idx,
      summarySnippet: itemText.slice(0, 140),
    };
  });

  return {
    summary,
    pageFingerprint,
    items,
    blockDetected: summary.blockDetected,
  };
}

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main() {
    const g = globalThis as unknown as { __mdeContentInitialized?: boolean };
    if (g.__mdeContentInitialized) return;
    g.__mdeContentInitialized = true;

    const highlighter = new OverlayHighlighter();
    const picker = new VisualElementPicker();

    browser.runtime.onMessage.addListener((rawMessage: unknown) => {
      const message = rawMessage as BgToContentMessage;
      if (!message || typeof message !== 'object' || !('type' in message)) return;

      switch (message.type) {
        case 'PING':
          return Promise.resolve({ ok: true, url: window.location.href });

        case 'CHECK_BLOCK_STATE':
          return Promise.resolve(detectBlockState(document, window.location.href));

        case 'DETECT_PAGE': {
          const { summary } = buildDetectionSummary(message.profile);
          return Promise.resolve(summary);
        }

        case 'SET_HIGHLIGHT': {
          if (!message.enabled) {
            highlighter.clear();
          } else {
            const { detection, pagination } = buildDetectionSummary(message.profile);
            highlighter.show(detection.items, pagination?.element ?? null);
          }
          return Promise.resolve({ ok: true });
        }

        case 'START_VISUAL_PICKER': {
          highlighter.clear();
          picker.start(
            message.mode,
            {
              onComplete: (profile) => {
                void browser.runtime.sendMessage({ type: 'PICKER_COMPLETED', profile });
              },
              onCancel: () => {
                void browser.runtime.sendMessage({ type: 'PICKER_CANCELLED' });
              },
            },
            message.existingProfile
          );
          return Promise.resolve({ ok: true });
        }

        case 'STOP_VISUAL_PICKER': {
          picker.stop(false);
          return Promise.resolve({ ok: true });
        }

        case 'SCAN_RESULT_ITEMS': {
          return Promise.resolve(buildScanResult(message.profile));
        }

        case 'CLICK_RESULT_ITEM': {
          return (async (): Promise<ClickItemResult> => {
            const detection = detectSearchResults(document, message.profile);
            const baseUrl = window.location.href;
            let targetItem: Element | undefined = detection.items.find((el) => {
              const t = findItemTrigger(el, baseUrl, message.profile);
              return computeItemFingerprint(el, t?.profileUrl) === message.fingerprint;
            });
            if (!targetItem) {
              targetItem = detection.items[message.indexOnPage];
            }
            if (!targetItem) {
              return { outcome: 'error', error: 'Result item not found on page.' };
            }

            const trigger = findItemTrigger(targetItem, baseUrl, message.profile);
            if (!trigger) {
              return { outcome: 'error', error: 'Clickable trigger not found inside item.' };
            }

            const beforeUrl = window.location.href;
            const beforeOverlays = snapshotOpenOverlays(document);
            const listCountBefore = detection.items.length;

            let unloading = false;
            const onUnload = () => {
              unloading = true;
            };
            window.addEventListener('beforeunload', onUnload, { once: true });

            safeClick(trigger.element);

            const deadline = Date.now() + 900;
            while (Date.now() < deadline) {
              if (unloading) {
                return { outcome: 'navigating' };
              }

              const opened = findNewlyOpenedOverlay(document, beforeOverlays, trigger.element);
              if (opened) {
                window.removeEventListener('beforeunload', onUnload);
                await waitForDomStability(document, {
                  quietMs: 250,
                  timeoutMs: 4000,
                  target: opened.overlay,
                });
                const detail = await extractDetailAcrossTabs(
                  document,
                  opened.overlay,
                  message.profile
                );
                detail.blockDetected = detectBlockState(document, window.location.href) ?? undefined;
                await closeOverlay(document, opened.overlay, opened.kind, trigger.element);
                return { outcome: 'modal_extracted', detail, returnedToList: true };
              }

              const urlChanged = window.location.href !== beforeUrl;
              const itemsDisappeared =
                !targetItem.isConnected ||
                detectSearchResults(document, message.profile).items.length === 0 ||
                (listCountBefore > 1 &&
                  detectSearchResults(document, message.profile).items.length === 0);

              if (urlChanged || itemsDisappeared) {
                window.removeEventListener('beforeunload', onUnload);
                await waitForDomStability(document, { quietMs: 320, timeoutMs: 7000 });
                const blockDetected = detectBlockState(document, window.location.href);
                if (blockDetected) {
                  return {
                    outcome: 'spa_extracted',
                    detail: {
                      url: window.location.href,
                      headingName: '',
                      pairs: [],
                      emails: [],
                      phones: [],
                      overrideValues: {},
                      blockDetected,
                    },
                    returnedToList: false,
                  };
                }

                const detail = await extractDetailAcrossTabs(
                  document,
                  undefined,
                  message.profile
                );
                const returnedToList = await performReturnToList(beforeUrl, message.profile);
                return { outcome: 'spa_extracted', detail, returnedToList };
              }

              await new Promise((r) => setTimeout(r, 60));
            }

            window.removeEventListener('beforeunload', onUnload);
            return { outcome: 'no_inpage_change' };
          })();
        }

        case 'EXTRACT_DETAIL_PAGE': {
          return (async () => {
            await waitForDomStability(document, { quietMs: 300, timeoutMs: 7000 });
            const blockDetected = detectBlockState(document, window.location.href);
            if (blockDetected) {
              return {
                url: window.location.href,
                headingName: '',
                pairs: [],
                emails: [],
                phones: [],
                overrideValues: {},
                blockDetected,
              };
            }
            return extractDetailAcrossTabs(document, undefined, message.profile);
          })();
        }

        case 'RETURN_TO_LIST': {
          return performReturnToList('', message.profile).then((ok) => ({ ok }));
        }

        case 'ADVANCE_PAGINATION': {
          return (async (): Promise<AdvancePaginationResult> => {
            const candidate = detectPaginationControl(document, message.profile);
            if (!candidate) {
              return { outcome: 'no_control' };
            }

            if (candidate.kind === 'rel-next' && candidate.element.tagName === 'LINK' && candidate.href) {
              window.location.href = new URL(candidate.href, window.location.href).href;
              return { outcome: 'navigating', kind: candidate.kind };
            }

            let unloading = false;
            const onUnload = () => {
              unloading = true;
            };
            window.addEventListener('beforeunload', onUnload, { once: true });

            safeClick(candidate.element);

            const deadline = Date.now() + 7000;
            while (Date.now() < deadline) {
              if (unloading) {
                return { outcome: 'navigating', kind: candidate.kind };
              }

              await waitForDomStability(document, { quietMs: 280, timeoutMs: 2500 });
              const detection = detectSearchResults(document, message.profile);
              const baseUrl = window.location.href;
              const triggerHrefs = detection.items.map(
                (item) => findItemTrigger(item, baseUrl, message.profile)?.profileUrl
              );
              const newFp = computePageFingerprint(detection.items, triggerHrefs);
              if (detection.items.length > 0 && newFp !== message.previousFingerprint) {
                window.removeEventListener('beforeunload', onUnload);
                return {
                  outcome: 'advanced',
                  kind: candidate.kind,
                  newPageFingerprint: newFp,
                };
              }
              await new Promise((r) => setTimeout(r, 120));
            }

            window.removeEventListener('beforeunload', onUnload);
            return { outcome: 'no_change', kind: candidate.kind };
          })();
        }

        default:
          return;
      }
    });
  },
});
