import { defineContentScript } from 'wxt/sandbox';
import { browser } from 'wxt/browser';
import { computeItemFingerprint, computePageFingerprint } from '../lib/dom/fingerprint';
import { closeOverlay, findNewlyOpenedOverlay, snapshotOpenOverlays } from '../lib/dom/modal-detector';
import {
  detectCurrentPageNumber,
  detectPaginationControl,
  detectTotalPages,
  findPageNumberControl,
} from '../lib/dom/pagination-detector';
import { hasVisibleSpinner, waitForCondition, waitForDomStability } from '../lib/dom/stability';
import { detectSearchResults } from '../lib/dom/structure-detector';
import { extractCleanText, isElementVisible } from '../lib/dom/traverse';
import { findItemTrigger } from '../lib/dom/trigger-detector';
import { extractDetailAcrossTabs } from '../lib/extraction/detail-tabs';
import { mapKvPairsToFields } from '../lib/extraction/field-mapper';
import { extractSummaryRowData } from '../lib/extraction/kv-extractor';
import { extractEmailsFromText, extractPhonesFromText } from '../lib/extraction/patterns';
import { OverlayHighlighter } from '../lib/overlay/highlighter';
import { VisualElementPicker } from '../lib/overlay/picker';
import { detectBlockState, isEmptyOrErrorDetailDocument } from '../lib/resilience/block-detector';
import { installGlobalErrorCapture } from '../lib/storage/error-log';
import type { PageDetectionSummary, PendingItem } from '../lib/types/job';
import type {
  AdvancePaginationResult,
  BgToContentMessage,
  ClickItemResult,
  ReturnToListResult,
  ScanItemsResult,
} from '../lib/types/messages';
import type { SiteProfile } from '../lib/types/profile';

const BACK_CONTROL_RE =
  /^(back|back\s+to\s+(search\s+results|results|search|list|directory)|return\s+to\s+(search\s+results|results|search|list|directory)|zurück|retour|indietro|tilbake|tillbaka|takaisin)$/i;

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

function backLinkDropsListQuery(backBtn: Element, expectedListUrl?: string): boolean {
  if (!expectedListUrl || backBtn.tagName !== 'A') return false;
  if (backBtn.hasAttribute('onclick') || backBtn.hasAttribute('ng-click')) return false;
  const rawHref = (backBtn.getAttribute('href') ?? '').trim();
  if (!rawHref || rawHref.startsWith('#') || /^javascript:/i.test(rawHref)) return false;
  try {
    const backUrl = new URL(rawHref, window.location.href);
    const expectedUrl = new URL(expectedListUrl, window.location.href);
    if (backUrl.origin !== expectedUrl.origin || backUrl.pathname !== expectedUrl.pathname) {
      return false;
    }
    return Boolean(expectedUrl.search) && backUrl.search !== expectedUrl.search;
  } catch {
    return false;
  }
}

async function performReturnToList(
  beforeUrl: string,
  profile?: SiteProfile,
  expectedListUrl?: string
): Promise<ReturnToListResult> {
  let unloading = false;
  const onUnload = () => {
    unloading = true;
  };
  window.addEventListener('beforeunload', onUnload, { once: true });
  window.addEventListener('pagehide', onUnload, { once: true });

  const backBtn = findBackButton(document);
  if (backBtn && !backLinkDropsListQuery(backBtn, expectedListUrl)) {
    safeClick(backBtn);
  } else if (window.history.length > 1 && window.location.href !== beforeUrl) {
    window.history.back();
  } else if (backBtn) {
    safeClick(backBtn);
  } else if (window.location.href !== beforeUrl) {
    window.history.back();
  }

  const settled = await waitForCondition(
    () =>
      unloading ||
      (!hasVisibleSpinner(document) && detectSearchResults(document, profile).items.length > 0),
    { intervalMs: 100, timeoutMs: 7000 }
  );

  window.removeEventListener('beforeunload', onUnload);
  window.removeEventListener('pagehide', onUnload);

  if (unloading) {
    return { ok: false, navigating: true };
  }

  if (settled) {
    await waitForDomStability(document, { quietMs: 250, timeoutMs: 4000 });
    return { ok: true, navigating: false };
  }
  return { ok: false, navigating: false };
}

function getNavigationResponseStatus(): number | undefined {
  try {
    const entry = performance.getEntriesByType('navigation')[0] as
      | (PerformanceNavigationTiming & { responseStatus?: number })
      | undefined;
    const status = entry?.responseStatus;
    if (typeof status === 'number' && status >= 100 && status <= 599) {
      return status;
    }
  } catch {
    // ignore
  }
  return undefined;
}

function buildDetectionSummary(profile?: SiteProfile): {
  summary: PageDetectionSummary;
  detection: ReturnType<typeof detectSearchResults>;
  pagination: ReturnType<typeof detectPaginationControl>;
} {
  const blockDetected = detectBlockState(document, window.location.href);
  const detection = detectSearchResults(document, profile);
  const pagination = detectPaginationControl(document, profile);
  const currentPageHint = detectCurrentPageNumber(document, profile);
  const totalInfo = detectTotalPages(
    document,
    detection.items.length,
    pagination !== null,
    currentPageHint,
    profile
  );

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
      detectedTotalPages: totalInfo.totalPages ?? undefined,
      detectedTotalItems: totalInfo.totalItems ?? undefined,
      totalPagesIsExact: totalInfo.totalPages !== null ? totalInfo.isExact : undefined,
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
    const { pairs, headingName } = extractSummaryRowData(
      item,
      detection.tableHeaders,
      trigger?.element
    );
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
    activePageNumber: detectCurrentPageNumber(document, profile),
    items,
    blockDetected: summary.blockDetected,
  };
}

async function waitAndBuildScanResult(
  profile?: SiteProfile,
  waitForItemsMs = 0
): Promise<ScanItemsResult> {
  if (waitForItemsMs > 0) {
    const start = Date.now();
    const remaining = () => Math.max(0, waitForItemsMs - (Date.now() - start));

    // If a loading spinner is active right now, wait for it to finish and the DOM to settle
    if (hasVisibleSpinner(document) && remaining() > 0) {
      await waitForDomStability(document, {
        quietMs: 280,
        timeoutMs: Math.min(remaining(), 8000),
      });
    }

    // If results haven't rendered yet (e.g., async fetch / DataTables init after back-navigation),
    // wait up to waitForItemsMs for either items or a block state to appear.
    const initialBlocked = detectBlockState(document, window.location.href);
    const initialCount = initialBlocked ? 0 : detectSearchResults(document, profile).items.length;
    if (!initialBlocked && (initialCount === 0 || hasVisibleSpinner(document)) && remaining() > 0) {
      const appeared = await waitForCondition(
        () =>
          Boolean(detectBlockState(document, window.location.href)) ||
          (!hasVisibleSpinner(document) && detectSearchResults(document, profile).items.length > 0),
        { intervalMs: 120, timeoutMs: remaining() }
      );
      if (appeared && !detectBlockState(document, window.location.href)) {
        // Give incremental row rendering a brief moment to settle
        await waitForDomStability(document, {
          quietMs: 250,
          timeoutMs: Math.min(Math.max(remaining(), 1000), 3500),
        });
      }
    }
  }

  return buildScanResult(profile);
}

async function runPaginationTransition(
  previousFingerprint: string,
  kind: string,
  profile: SiteProfile | undefined,
  triggerAction: () => void
): Promise<AdvancePaginationResult> {
  let unloading = false;
  const onUnload = () => {
    unloading = true;
  };
  window.addEventListener('beforeunload', onUnload, { once: true });
  window.addEventListener('pagehide', onUnload, { once: true });

  triggerAction();

  const deadline = Date.now() + 15000;
  try {
    while (Date.now() < deadline) {
      if (unloading) {
        return { outcome: 'navigating', kind };
      }

      const remainingMs = Math.max(250, deadline - Date.now());
      await waitForDomStability(document, {
        quietMs: 280,
        timeoutMs: Math.min(2500, remainingMs),
      });

      if (unloading) {
        return { outcome: 'navigating', kind };
      }

      if (hasVisibleSpinner(document)) {
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }

      const detection = detectSearchResults(document, profile);
      const baseUrl = window.location.href;
      const triggerHrefs = detection.items.map(
        (item) => findItemTrigger(item, baseUrl, profile)?.profileUrl
      );
      const newFp = computePageFingerprint(detection.items, triggerHrefs);
      if (detection.items.length > 0 && newFp !== previousFingerprint) {
        return {
          outcome: 'advanced',
          kind,
          newPageFingerprint: newFp,
        };
      }
      await new Promise((r) => setTimeout(r, 150));
    }

    return { outcome: 'no_change', kind };
  } finally {
    window.removeEventListener('beforeunload', onUnload);
    window.removeEventListener('pagehide', onUnload);
  }
}

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main() {
    const g = globalThis as unknown as { __mdeContentInitialized?: boolean };
    if (g.__mdeContentInitialized) return;
    g.__mdeContentInitialized = true;

    const runtimeWithUrl = browser.runtime as unknown as {
      getURL?: (path: string) => string;
    };
    const extensionOriginPrefix =
      typeof runtimeWithUrl.getURL === 'function'
        ? runtimeWithUrl.getURL('/')
        : '';

    installGlobalErrorCapture('content', {
      filterExtensionOrigin: true,
      extensionOriginPrefix,
      onEntry: (entry) => {
        browser.runtime.sendMessage({ type: 'RECORD_RUNTIME_ERROR', entry }).catch(() => {});
      },
    });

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
          return waitAndBuildScanResult(message.profile, message.waitForItemsMs ?? 0);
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
            window.addEventListener('pagehide', onUnload, { once: true });

            const cleanupUnload = () => {
              window.removeEventListener('beforeunload', onUnload);
              window.removeEventListener('pagehide', onUnload);
            };

            safeClick(trigger.element);

            const deadline = Date.now() + 1500;
            while (Date.now() < deadline) {
              if (unloading) {
                cleanupUnload();
                return { outcome: 'navigating' };
              }

              const opened = findNewlyOpenedOverlay(document, beforeOverlays, trigger.element);
              if (opened) {
                cleanupUnload();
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
                cleanupUnload();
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
                const ret = await performReturnToList(beforeUrl, message.profile);
                return { outcome: 'spa_extracted', detail, returnedToList: ret.ok };
              }

              await new Promise((r) => setTimeout(r, 60));
            }

            cleanupUnload();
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
            const detail = await extractDetailAcrossTabs(document, undefined, message.profile);
            detail.httpStatus = getNavigationResponseStatus();
            detail.emptyOrErrorPage = isEmptyOrErrorDetailDocument(document);
            return detail;
          })();
        }

        case 'RETURN_TO_LIST': {
          return performReturnToList('', message.profile, message.expectedListUrl);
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

            return runPaginationTransition(
              message.previousFingerprint,
              candidate.kind,
              message.profile,
              () => safeClick(candidate.element)
            );
          })();
        }

        case 'NAVIGATE_TO_PAGE': {
          return (async (): Promise<AdvancePaginationResult> => {
            if (message.targetPageNumber !== null) {
              const jump = findPageNumberControl(
                document,
                message.targetPageNumber,
                message.profile
              );
              if (jump) {
                const res = await runPaginationTransition(
                  message.previousFingerprint,
                  jump.kind,
                  message.profile,
                  () => {
                    if (jump.kind === 'select-option' && jump.optionValue !== undefined) {
                      const selectEl = jump.element as HTMLSelectElement;
                      selectEl.value = jump.optionValue;
                      selectEl.dispatchEvent(new Event('input', { bubbles: true }));
                      selectEl.dispatchEvent(new Event('change', { bubbles: true }));
                    } else {
                      safeClick(jump.element);
                    }
                  }
                );
                if (res.outcome === 'advanced' || res.outcome === 'navigating') {
                  return res;
                }
              }
            }

            // Fallback: advance one page via Next / Load More control
            const candidate = detectPaginationControl(document, message.profile);
            if (!candidate) {
              return { outcome: 'no_control' };
            }

            if (candidate.kind === 'rel-next' && candidate.element.tagName === 'LINK' && candidate.href) {
              window.location.href = new URL(candidate.href, window.location.href).href;
              return { outcome: 'navigating', kind: candidate.kind };
            }

            return runPaginationTransition(
              message.previousFingerprint,
              candidate.kind,
              message.profile,
              () => safeClick(candidate.element)
            );
          })();
        }

        default:
          return;
      }
    });
  },
});
