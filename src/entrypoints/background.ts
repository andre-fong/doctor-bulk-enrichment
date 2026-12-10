import { defineBackground } from 'wxt/sandbox';
import { browser } from 'wxt/browser';
import { buildMergedDoctorRecord } from '../lib/extraction/merger';
import { sleepWithJitter } from '../lib/resilience/throttle';
import {
  addSkippedItem,
  clearAllDbData,
  getAllRecords,
  getAllSkippedItems,
  upsertRecord,
} from '../lib/storage/db';
import { matchSiteProfile } from '../lib/storage/profile-matcher';
import {
  deleteProfile,
  loadJobConfig,
  loadJobState,
  loadProfiles,
  resetJobState,
  saveJobConfig,
  saveJobState,
  saveProfiles,
  upsertProfile,
} from '../lib/storage/state-store';
import { createInitialJobState, isRunningPhase, type JobState, type PageDetectionSummary } from '../lib/types/job';
import type {
  AdvancePaginationResult,
  BgBroadcastMessage,
  BgToContentMessage,
  ClickItemResult,
  ContentToBgMessage,
  ExtractedDetailPayload,
  PanelToBgMessage,
  ScanItemsResult,
} from '../lib/types/messages';
import type { SiteProfile } from '../lib/types/profile';

const WATCHDOG_ALARM = 'mde-job-watchdog';

export default defineBackground(() => {
  // Wire native Side Panel (Chrome) and Sidebar Action (Firefox)
  const chromeGlobal = (globalThis as unknown as {
    chrome?: { sidePanel?: { setPanelBehavior: (opts: { openPanelOnActionClick: boolean }) => Promise<void> } };
  }).chrome;

  if (chromeGlobal?.sidePanel?.setPanelBehavior) {
    chromeGlobal.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }

  const ffBrowser = browser as unknown as {
    sidebarAction?: { open: () => Promise<void> };
  };
  if (browser.action && ffBrowser.sidebarAction?.open) {
    browser.action.onClicked.addListener(() => {
      // Must be called synchronously inside user gesture on Firefox
      void ffBrowser.sidebarAction!.open();
    });
  }

  let runnerActive = false;
  let abortSignal = false;
  let spawnedTabResolver: ((tabId: number | null) => void) | null = null;
  let spawnedCaptureSourceTabId: number | null = null;

  async function broadcast(msg: BgBroadcastMessage): Promise<void> {
    try {
      await browser.runtime.sendMessage(msg);
    } catch {
      // Side panel might be closed; ignore safely
    }
  }

  async function broadcastRecords(): Promise<void> {
    const [records, skipped] = await Promise.all([getAllRecords(), getAllSkippedItems()]);
    await broadcast({ type: 'RECORDS_UPDATED', records, skipped });
  }

  async function updateAndBroadcastState(state: JobState): Promise<JobState> {
    state.updatedAt = new Date().toISOString();
    await saveJobState(state);
    await broadcast({ type: 'JOB_STATE_UPDATED', state });
    return state;
  }

  async function sendToTab<T>(tabId: number, message: BgToContentMessage, retries = 5): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        return (await browser.tabs.sendMessage(tabId, message)) as T;
      } catch (err) {
        lastError = err;
        await new Promise((r) => setTimeout(r, 250));
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Content script unreachable');
  }

  function prepareTabLoadWaiter(
    tabId: number,
    options: { timeoutMs?: number; requireHttpUrl?: boolean } = {}
  ): { wait: () => Promise<boolean>; cancel: () => void } {
    const timeoutMs = options.timeoutMs ?? 15000;
    const requireHttpUrl = options.requireHttpUrl ?? false;
    let completed = false;
    let settled = false;
    let resolveFn: ((ok: boolean) => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      browser.tabs.onUpdated.removeListener(listener);
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (resolveFn) {
        setTimeout(() => resolveFn!(ok), 140);
      } else {
        completed = ok;
      }
    };

    const listener = (updatedId: number, info: { status?: string }, tab?: { url?: string }) => {
      if (updatedId !== tabId || info.status !== 'complete') return;
      if (requireHttpUrl && (!tab?.url || !/^https?:/i.test(tab.url))) return;
      finish(true);
    };

    browser.tabs.onUpdated.addListener(listener);

    return {
      wait: async () => {
        if (settled) {
          await new Promise((r) => setTimeout(r, 140));
          return completed;
        }
        return new Promise<boolean>((resolve) => {
          resolveFn = resolve;
          timer = setTimeout(() => finish(false), timeoutMs);
          // Also inspect current tab in case load already completed before wait() was called
          browser.tabs
            .get(tabId)
            .then((t) => {
              if (
                settled ||
                t.status !== 'complete' ||
                (requireHttpUrl && (!t.url || !/^https?:/i.test(t.url)))
              ) {
                return;
              }
              // Only short-circuit if listener already saw completion; otherwise let onUpdated or short poll resolve
            })
            .catch(() => finish(false));
        });
      },
      cancel: () => {
        settled = true;
        cleanup();
      },
    };
  }

  async function waitForTabComplete(
    tabId: number,
    timeoutMs = 15000,
    requireHttpUrl = false
  ): Promise<boolean> {
    try {
      const initial = await browser.tabs.get(tabId);
      const urlOk = !requireHttpUrl || Boolean(initial.url && /^https?:/i.test(initial.url));
      if (initial.status === 'complete' && urlOk) {
        await new Promise((r) => setTimeout(r, 140));
        return true;
      }
    } catch {
      return false;
    }

    return new Promise((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        browser.tabs.onUpdated.removeListener(listener);
        clearTimeout(timer);
        setTimeout(() => resolve(ok), 140);
      };
      const listener = (updatedId: number, info: { status?: string }, tab?: { url?: string }) => {
        if (updatedId !== tabId || info.status !== 'complete') return;
        if (requireHttpUrl && (!tab?.url || !/^https?:/i.test(tab.url))) return;
        done(true);
      };
      const timer = setTimeout(() => done(false), timeoutMs);
      browser.tabs.onUpdated.addListener(listener);
    });
  }

  async function waitForSpawnedTabReady(tabId: number, timeoutMs = 15000): Promise<boolean> {
    return waitForTabComplete(tabId, timeoutMs, true);
  }

  async function getMatchedProfileForTab(tabId: number): Promise<SiteProfile | undefined> {
    try {
      const [tab, profiles] = await Promise.all([browser.tabs.get(tabId), loadProfiles()]);
      if (!tab.url) return undefined;
      return matchSiteProfile(tab.url, profiles);
    } catch {
      return undefined;
    }
  }

  async function closeReusableDetailTab(state: JobState): Promise<void> {
    if (state.detailTabId !== null) {
      const id = state.detailTabId;
      state.detailTabId = null;
      try {
        await browser.tabs.remove(id);
      } catch {
        // already closed
      }
    }
  }

  async function saveExtractedOrSkip(
    state: JobState,
    detail: ExtractedDetailPayload | undefined
  ): Promise<void> {
    const pending = state.pendingItem;
    if (!pending) return;

    const record = buildMergedDoctorRecord({
      recordId: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      profileUrl: detail?.url || pending.profileUrl || '',
      sourcePageUrl: pending.sourcePageUrl,
      summaryData: pending.summaryData,
      summaryUnmapped: pending.summaryUnmapped,
      summaryEmails: pending.summaryEmails,
      summaryPhones: pending.summaryPhones,
      detail,
    });

    if (!record.core.Name.trim()) {
      await addSkippedItem({
        id: `skip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        pageNumber: state.currentPage,
        sourcePageUrl: pending.sourcePageUrl,
        profileUrl: record.profileUrl || undefined,
        summarySnippet: pending.summarySnippet || '(empty row)',
        reason: 'Missing required Name after merging summary and detail views.',
      });
      state.stats.skippedOrErrors += 1;
    } else {
      const res = await upsertRecord(record);
      if (res.inserted) {
        state.stats.extracted += 1;
        if (res.mergedRecord.warnings.length > 0) {
          state.stats.warningsCount += 1;
        }
      } else if (res.duplicate) {
        state.stats.duplicatesSkipped += 1;
      }
    }

    if (!state.processedItemKeys.includes(pending.fingerprint)) {
      state.processedItemKeys.push(pending.fingerprint);
    }
    state.pendingItem = null;
    await broadcastRecords();
  }

  async function ensureReusableDetailTab(
    state: JobState,
    url: string
  ): Promise<{ tabId: number; waiter: { wait: () => Promise<boolean>; cancel: () => void } }> {
    if (state.detailTabId !== null) {
      try {
        await browser.tabs.get(state.detailTabId);
        const waiter = prepareTabLoadWaiter(state.detailTabId, {
          timeoutMs: 15000,
          requireHttpUrl: true,
        });
        await browser.tabs.update(state.detailTabId, { url, active: false });
        return { tabId: state.detailTabId, waiter };
      } catch {
        state.detailTabId = null;
      }
    }
    const created = await browser.tabs.create({ url, active: false });
    if (created.id === undefined) {
      throw new Error('Failed to create reusable detail tab');
    }
    state.detailTabId = created.id;
    const waiter = {
      wait: () => waitForTabComplete(created.id!, 15000, true),
      cancel: () => {},
    };
    return { tabId: created.id, waiter };
  }

  async function runLoop(): Promise<void> {
    if (runnerActive) return;
    runnerActive = true;
    abortSignal = false;

    try {
      await browser.alarms.create(WATCHDOG_ALARM, { periodInMinutes: 0.5 });
    } catch {
      // ignore if alarm period < 1 min in some browsers
    }

    try {
      while (!abortSignal) {
        let state = await loadJobState();
        if (!isRunningPhase(state.phase)) break;
        if (state.sourceTabId === null) {
          state.phase = 'STOPPED';
          state.statusMessage = 'Source tab was closed or unavailable.';
          await updateAndBroadcastState(state);
          break;
        }
        const sourceTabId = state.sourceTabId;

        const profile = await getMatchedProfileForTab(sourceTabId);
        state.activeProfileId = profile?.id ?? null;

        if (state.phase === 'RUNNING_SCAN_PAGE') {
          state.statusMessage = `Scanning page ${Math.max(1, state.currentPage)} for directory entries...`;
          await updateAndBroadcastState(state);

          let scan: ScanItemsResult;
          try {
            await waitForTabComplete(state.sourceTabId, 10000);
            scan = await sendToTab<ScanItemsResult>(state.sourceTabId, {
              type: 'SCAN_RESULT_ITEMS',
              profile,
            });
          } catch (err) {
            state.phase = 'PAUSED_USER';
            state.statusMessage = `Unable to reach directory page: ${err instanceof Error ? err.message : 'content script error'}`;
            await updateAndBroadcastState(state);
            break;
          }

          if (scan.blockDetected) {
            state.phase = 'PAUSED_BLOCKED';
            state.pauseReason = scan.blockDetected;
            state.statusMessage = scan.blockDetected.message;
            await updateAndBroadcastState(state);
            break;
          }

          if (state.currentPage === 0) {
            state.currentPage = 1;
          }

          if (scan.items.length === 0) {
            state.phase = 'COMPLETED';
            state.statusMessage =
              state.stats.extracted > 0
                ? `Completed. Extracted ${state.stats.extracted} records.`
                : 'No directory items detected on this page.';
            await closeReusableDetailTab(state);
            await updateAndBroadcastState(state);
            break;
          }

          state.currentPageItemCount = scan.items.length;
          state.lastPageFingerprint = scan.pageFingerprint;

          const processedSet = new Set(state.processedItemKeys);
          const nextItem = scan.items.find((item) => !processedSet.has(item.fingerprint));

          if (!nextItem) {
            state.phase = 'RUNNING_ADVANCE_PAGE';
            state.statusMessage = `Page ${state.currentPage} finished. Checking pagination...`;
            await updateAndBroadcastState(state);
            continue;
          }

          state.currentPageItemIndex = nextItem.indexOnPage + 1;
          state.pendingItem = nextItem;
          state.phase = 'RUNNING_EXTRACT_ITEM';
          state.statusMessage = `Page ${state.currentPage}: preparing item ${nextItem.indexOnPage + 1} of ${scan.items.length}...`;
          await updateAndBroadcastState(state);
          continue;
        }

        if (state.phase === 'RUNNING_EXTRACT_ITEM') {
          const item = state.pendingItem;
          if (!item) {
            state.phase = 'RUNNING_SCAN_PAGE';
            await updateAndBroadcastState(state);
            continue;
          }

          // Polite randomized delay between items (skip before very first item)
          if (state.stats.extracted > 0 || state.stats.skippedOrErrors > 0) {
            const okToContinue = await sleepWithJitter(
              state.config.minDelayMs,
              state.config.maxDelayMs,
              () => abortSignal
            );
            state = await loadJobState();
            if (!okToContinue || !isRunningPhase(state.phase)) break;
          }

          state.phase = 'RUNNING_WAIT_DETAIL';
          state.statusMessage = `Page ${state.currentPage}: extracting ${item.summaryData.Name || `item ${item.indexOnPage + 1}`}...`;
          await updateAndBroadcastState(state);

          // Pattern 1: Standard <a href> -> single reusable background tab
          if (item.triggerKind === 'background-tab' && item.profileUrl) {
            try {
              const { tabId: detailTabId, waiter } = await ensureReusableDetailTab(
                state,
                item.profileUrl
              );
              await saveJobState(state);
              await waiter.wait();

              state = await loadJobState();
              if (abortSignal || !isRunningPhase(state.phase)) break;

              const detailProfile = await getMatchedProfileForTab(detailTabId);
              const detail = await sendToTab<ExtractedDetailPayload>(detailTabId, {
                type: 'EXTRACT_DETAIL_PAGE',
                profile: detailProfile ?? profile,
              });

              if (detail.blockDetected) {
                try {
                  await browser.tabs.update(detailTabId, { active: true });
                } catch {
                  // ignore
                }
                state.phase = 'PAUSED_BLOCKED';
                state.pauseReason = detail.blockDetected;
                state.statusMessage = detail.blockDetected.message;
                await updateAndBroadcastState(state);
                break;
              }

              await saveExtractedOrSkip(state, detail);
              state.phase = 'RUNNING_SCAN_PAGE';
              await updateAndBroadcastState(state);
              continue;
            } catch (err) {
              await addSkippedItem({
                id: `skip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                timestamp: new Date().toISOString(),
                pageNumber: state.currentPage,
                sourcePageUrl: item.sourcePageUrl,
                profileUrl: item.profileUrl,
                summarySnippet: item.summarySnippet,
                reason: `Detail tab failed: ${err instanceof Error ? err.message : 'unknown error'}`,
              });
              state.stats.skippedOrErrors += 1;
              if (!state.processedItemKeys.includes(item.fingerprint)) {
                state.processedItemKeys.push(item.fingerprint);
              }
              state.pendingItem = null;
              state.phase = 'RUNNING_SCAN_PAGE';
              await broadcastRecords();
              await updateAndBroadcastState(state);
              continue;
            }
          }

          // Pattern 2-5: Interactive trigger (Modal, SPA route, Postback reload, or JS-spawned tab)
          let spawnedTabPromise: Promise<number | null> | null = null;
          spawnedCaptureSourceTabId = sourceTabId;
          spawnedTabPromise = new Promise<number | null>((resolve) => {
            const timer = setTimeout(() => {
              if (spawnedTabResolver === resolve) spawnedTabResolver = null;
              resolve(null);
            }, 3000);
            spawnedTabResolver = (tabId) => {
              clearTimeout(timer);
              spawnedTabResolver = null;
              resolve(tabId);
            };
          });

          const postbackWaiter = prepareTabLoadWaiter(sourceTabId, {
            timeoutMs: 15000,
            requireHttpUrl: true,
          });
          let clickRes: ClickItemResult;
          try {
            clickRes = await sendToTab<ClickItemResult>(
              sourceTabId,
              {
                type: 'CLICK_RESULT_ITEM',
                indexOnPage: item.indexOnPage,
                fingerprint: item.fingerprint,
                profile,
              },
              1
            );
          } catch {
            // Port closed because a full-page postback navigation unloaded the content script!
            clickRes = { outcome: 'navigating' };
          }

          if (clickRes.outcome === 'modal_extracted' || clickRes.outcome === 'spa_extracted') {
            postbackWaiter.cancel();
            spawnedCaptureSourceTabId = null;
            if (clickRes.detail?.blockDetected) {
              state.phase = 'PAUSED_BLOCKED';
              state.pauseReason = clickRes.detail.blockDetected;
              state.statusMessage = clickRes.detail.blockDetected.message;
              await updateAndBroadcastState(state);
              break;
            }
            await saveExtractedOrSkip(state, clickRes.detail);
            if (clickRes.outcome === 'spa_extracted' && clickRes.returnedToList === false) {
              await sendToTab(sourceTabId, { type: 'RETURN_TO_LIST', profile });
            }
            state.phase = 'RUNNING_SCAN_PAGE';
            await updateAndBroadcastState(state);
            continue;
          }

          if (clickRes.outcome === 'navigating') {
            spawnedCaptureSourceTabId = null;
            await postbackWaiter.wait();
            state = await loadJobState();
            if (abortSignal || !isRunningPhase(state.phase)) break;

            const detail = await sendToTab<ExtractedDetailPayload>(sourceTabId, {
              type: 'EXTRACT_DETAIL_PAGE',
              profile,
            });
            if (detail.blockDetected) {
              state.phase = 'PAUSED_BLOCKED';
              state.pauseReason = detail.blockDetected;
              state.statusMessage = detail.blockDetected.message;
              await updateAndBroadcastState(state);
              break;
            }
            await saveExtractedOrSkip(state, detail);
            state.phase = 'RUNNING_RETURN_TO_LIST';
            await updateAndBroadcastState(state);
            const returnWaiter = prepareTabLoadWaiter(sourceTabId, {
              timeoutMs: 12000,
              requireHttpUrl: true,
            });
            try {
              await sendToTab(sourceTabId, { type: 'RETURN_TO_LIST', profile }, 1);
            } catch {
              // Port closed on back navigation
            }
            await returnWaiter.wait();
            state.phase = 'RUNNING_SCAN_PAGE';
            await updateAndBroadcastState(state);
            continue;
          }

          postbackWaiter.cancel();

          if (clickRes.outcome === 'no_inpage_change') {
            // Wait to see if JS-spawned tab (window.open / ng-click) opened!
            const newTabId = await spawnedTabPromise;
            spawnedCaptureSourceTabId = null;

            if (newTabId !== null) {
              state.spawnedTabId = newTabId;
              await saveJobState(state);
              await waitForSpawnedTabReady(newTabId, 15000);

              const spawnedProfile = await getMatchedProfileForTab(newTabId);
              const detail = await sendToTab<ExtractedDetailPayload>(newTabId, {
                type: 'EXTRACT_DETAIL_PAGE',
                profile: spawnedProfile ?? profile,
              });

              if (detail.blockDetected) {
                state.phase = 'PAUSED_BLOCKED';
                state.pauseReason = detail.blockDetected;
                state.statusMessage = detail.blockDetected.message;
                await updateAndBroadcastState(state);
                break;
              }

              await saveExtractedOrSkip(state, detail);
              state.spawnedTabId = null;
              try {
                await browser.tabs.remove(newTabId);
              } catch {
                // ignore
              }
              try {
                await browser.tabs.update(sourceTabId, { active: true });
              } catch {
                // ignore
              }
              state.phase = 'RUNNING_SCAN_PAGE';
              await updateAndBroadcastState(state);
              continue;
            }
          }

          spawnedCaptureSourceTabId = null;
          // Fallback: save summary row if valid Name exists, else record skip
          await saveExtractedOrSkip(state, undefined);
          state.phase = 'RUNNING_SCAN_PAGE';
          await updateAndBroadcastState(state);
          continue;
        }

        if (state.phase === 'RUNNING_WAIT_DETAIL' || state.phase === 'RUNNING_RETURN_TO_LIST') {
          // Recovery path if service worker woke up after a postback reload on sourceTabId
          await waitForTabComplete(state.sourceTabId, 10000);
          if (state.phase === 'RUNNING_WAIT_DETAIL' && state.pendingItem) {
            const detail = await sendToTab<ExtractedDetailPayload>(state.sourceTabId, {
              type: 'EXTRACT_DETAIL_PAGE',
              profile,
            });
            if (detail.blockDetected) {
              state.phase = 'PAUSED_BLOCKED';
              state.pauseReason = detail.blockDetected;
              state.statusMessage = detail.blockDetected.message;
              await updateAndBroadcastState(state);
              break;
            }
            await saveExtractedOrSkip(state, detail);
            await sendToTab(state.sourceTabId, { type: 'RETURN_TO_LIST', profile });
            await waitForTabComplete(state.sourceTabId, 12000);
          }
          state.phase = 'RUNNING_SCAN_PAGE';
          await updateAndBroadcastState(state);
          continue;
        }

        if (state.phase === 'RUNNING_ADVANCE_PAGE') {
          const maxAllowed = state.config.allPages
            ? Math.max(1, state.config.allPagesCap)
            : Math.max(1, state.config.maxPages);

          if (state.currentPage >= maxAllowed) {
            state.phase = 'COMPLETED';
            state.statusMessage = `Completed ${state.currentPage} page(s). Extracted ${state.stats.extracted} records.`;
            await closeReusableDetailTab(state);
            await updateAndBroadcastState(state);
            break;
          }

          const okDelay = await sleepWithJitter(
            state.config.minDelayMs,
            state.config.maxDelayMs,
            () => abortSignal
          );
          state = await loadJobState();
          if (!okDelay || !isRunningPhase(state.phase)) break;

          state.phase = 'RUNNING_WAIT_NEXT_PAGE';
          state.statusMessage = `Advancing from page ${state.currentPage} to page ${state.currentPage + 1}...`;
          await updateAndBroadcastState(state);

          const nextPageWaiter = prepareTabLoadWaiter(sourceTabId, {
            timeoutMs: 15000,
            requireHttpUrl: true,
          });
          let adv: AdvancePaginationResult;
          try {
            adv = await sendToTab<AdvancePaginationResult>(
              sourceTabId,
              {
                type: 'ADVANCE_PAGINATION',
                profile,
                previousFingerprint: state.lastPageFingerprint,
              },
              1
            );
          } catch {
            adv = { outcome: 'navigating' };
          }

          if (adv.outcome === 'navigating') {
            await nextPageWaiter.wait();
            state = await loadJobState();
            if (abortSignal || !isRunningPhase(state.phase)) break;
            state.currentPage += 1;
            state.phase = 'RUNNING_SCAN_PAGE';
            await updateAndBroadcastState(state);
            continue;
          }
          nextPageWaiter.cancel();

          if (adv.outcome === 'advanced') {
            state.currentPage += 1;
            state.phase = 'RUNNING_SCAN_PAGE';
            await updateAndBroadcastState(state);
            continue;
          }

          // no_control, no_change, or error -> stop gracefully
          state.phase = 'COMPLETED';
          state.statusMessage =
            adv.outcome === 'no_control'
              ? `Completed on page ${state.currentPage} (no further pages).`
              : `Completed on page ${state.currentPage} (page results unchanged).`;
          await closeReusableDetailTab(state);
          await updateAndBroadcastState(state);
          break;
        }

        if (state.phase === 'RUNNING_WAIT_NEXT_PAGE') {
          // Recovery if SW slept while postback pagination reloaded
          await waitForTabComplete(state.sourceTabId, 12000);
          state.currentPage += 1;
          state.phase = 'RUNNING_SCAN_PAGE';
          await updateAndBroadcastState(state);
          continue;
        }
      }
    } finally {
      runnerActive = false;
      try {
        await browser.alarms.clear(WATCHDOG_ALARM);
      } catch {
        // ignore
      }
    }
  }

  // Capture JS-spawned tabs (window.open / ng-click)
  browser.tabs.onCreated.addListener((tab) => {
    if (
      spawnedTabResolver &&
      spawnedCaptureSourceTabId !== null &&
      tab.id !== undefined &&
      (tab.openerTabId === spawnedCaptureSourceTabId || tab.openerTabId === undefined)
    ) {
      spawnedTabResolver(tab.id);
    }
  });

  // Wake state machine if SW restarted during postback reload
  browser.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
    if (changeInfo.status !== 'complete' || runnerActive) return;
    const state = await loadJobState();
    if (
      isRunningPhase(state.phase) &&
      state.sourceTabId === tabId &&
      (state.phase === 'RUNNING_WAIT_DETAIL' ||
        state.phase === 'RUNNING_RETURN_TO_LIST' ||
        state.phase === 'RUNNING_WAIT_NEXT_PAGE')
    ) {
      void runLoop();
    }
  });

  browser.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name !== WATCHDOG_ALARM || runnerActive) return;
    const state = await loadJobState();
    if (isRunningPhase(state.phase)) {
      void runLoop();
    }
  });

  browser.runtime.onMessage.addListener((rawMessage: unknown) => {
    const msg = rawMessage as PanelToBgMessage | ContentToBgMessage;
    if (!msg || typeof msg !== 'object' || !('type' in msg)) return;

    switch (msg.type) {
      case 'GET_STATE':
        return loadJobState();

      case 'GET_RECORDS':
        return getAllRecords();

      case 'GET_SKIPPED':
        return getAllSkippedItems();

      case 'GET_PROFILES':
        return loadProfiles();

      case 'UPDATE_CONFIG':
        return (async () => {
          const curConfig = await loadJobConfig();
          const merged = { ...curConfig, ...msg.config };
          await saveJobConfig(merged);
          const state = await loadJobState();
          state.config = merged;
          await updateAndBroadcastState(state);
          return merged;
        })();

      case 'SCAN_TAB':
        return (async (): Promise<PageDetectionSummary> => {
          const profile = await getMatchedProfileForTab(msg.tabId);
          const summary = await sendToTab<PageDetectionSummary>(msg.tabId, {
            type: 'DETECT_PAGE',
            profile,
          }, 2);
          await broadcast({ type: 'DETECTION_UPDATED', tabId: msg.tabId, summary });
          return summary;
        })();

      case 'TOGGLE_HIGHLIGHT':
        return (async () => {
          const profile = await getMatchedProfileForTab(msg.tabId);
          return sendToTab(msg.tabId, {
            type: 'SET_HIGHLIGHT',
            enabled: msg.enabled,
            profile,
          }, 2);
        })();

      case 'START_PICKER':
        return (async () => {
          const profiles = await loadProfiles();
          const existing = msg.existingProfileId
            ? profiles.find((p) => p.id === msg.existingProfileId)
            : await getMatchedProfileForTab(msg.tabId);
          return sendToTab(msg.tabId, {
            type: 'START_VISUAL_PICKER',
            mode: msg.mode,
            existingProfile: existing,
          }, 2);
        })();

      case 'CANCEL_PICKER':
        return sendToTab(msg.tabId, { type: 'STOP_VISUAL_PICKER' }, 1);

      case 'PICKER_COMPLETED':
        return (async () => {
          const profiles = await upsertProfile(msg.profile);
          await broadcast({ type: 'PROFILES_UPDATED', profiles });
          return { ok: true, profiles };
        })();

      case 'PICKER_CANCELLED':
        return Promise.resolve({ ok: true });

      case 'SAVE_PROFILE':
        return (async () => {
          const profiles = await upsertProfile(msg.profile);
          await broadcast({ type: 'PROFILES_UPDATED', profiles });
          return profiles;
        })();

      case 'DELETE_PROFILE':
        return (async () => {
          const profiles = await deleteProfile(msg.profileId);
          await broadcast({ type: 'PROFILES_UPDATED', profiles });
          return profiles;
        })();

      case 'IMPORT_PROFILES':
        return (async () => {
          const existing = await loadProfiles();
          const byId = new Map(existing.map((p) => [p.id, p]));
          for (const p of msg.profiles) {
            if (p && p.id && p.hostname && p.itemSelector !== undefined) {
              byId.set(p.id, p);
            }
          }
          const merged = Array.from(byId.values());
          await saveProfiles(merged);
          await broadcast({ type: 'PROFILES_UPDATED', profiles: merged });
          return merged;
        })();

      case 'START_JOB':
        return (async () => {
          abortSignal = true;
          // Wait briefly if an earlier loop is winding down
          let guard = 0;
          while (runnerActive && guard < 20) {
            await new Promise((r) => setTimeout(r, 50));
            guard++;
          }
          await saveJobConfig(msg.config);
          const [tab, existingRecords, existingSkipped] = await Promise.all([
            browser.tabs.get(msg.tabId),
            getAllRecords(),
            getAllSkippedItems(),
          ]);
          const origin = tab.url ? new URL(tab.url).origin : '';
          const next = createInitialJobState(msg.config);
          next.phase = 'RUNNING_SCAN_PAGE';
          next.sourceTabId = msg.tabId;
          next.sourceOrigin = origin;
          next.startedAt = new Date().toISOString();
          next.stats.extracted = existingRecords.length;
          next.stats.skippedOrErrors = existingSkipped.length;
          next.stats.warningsCount = existingRecords.filter((r) => r.warnings.length > 0).length;
          next.statusMessage = 'Starting extraction...';
          await updateAndBroadcastState(next);
          void runLoop();
          return next;
        })();

      case 'PAUSE_JOB':
        return (async () => {
          abortSignal = true;
          const state = await loadJobState();
          if (isRunningPhase(state.phase)) {
            state.phase = 'PAUSED_USER';
            state.pauseReason = {
              kind: 'manual',
              message: 'Paused by user.',
              url: state.sourceOrigin,
              detectedAt: new Date().toISOString(),
            };
            state.statusMessage = 'Paused by user. You can export partial CSV or click Resume.';
            await updateAndBroadcastState(state);
          }
          return state;
        })();

      case 'RESUME_JOB':
        return (async () => {
          const state = await loadJobState();
          if (state.phase === 'PAUSED_USER' || state.phase === 'PAUSED_BLOCKED') {
            if (state.detailTabId !== null && state.pauseReason?.kind) {
              // If user solved block on detailTab, close detailTab? Better: switch back to sourceTab and re-scan pending item!
              try {
                if (state.sourceTabId !== null) {
                  await browser.tabs.update(state.sourceTabId, { active: true });
                }
              } catch {
                // ignore
              }
            }
            state.pauseReason = null;
            state.pendingItem = null;
            state.phase = 'RUNNING_SCAN_PAGE';
            state.statusMessage = 'Resuming extraction...';
            await updateAndBroadcastState(state);
            void runLoop();
          }
          return state;
        })();

      case 'STOP_JOB':
        return (async () => {
          abortSignal = true;
          const state = await loadJobState();
          state.phase = 'STOPPED';
          state.pendingItem = null;
          state.pauseReason = null;
          state.statusMessage = `Stopped. ${state.stats.extracted} records available for export.`;
          await closeReusableDetailTab(state);
          await updateAndBroadcastState(state);
          return state;
        })();

      case 'CLEAR_SESSION':
        return (async () => {
          abortSignal = true;
          const prev = await loadJobState();
          await closeReusableDetailTab(prev);
          await clearAllDbData();
          const fresh = await resetJobState();
          await broadcastRecords();
          await broadcast({ type: 'JOB_STATE_UPDATED', state: fresh });
          return fresh;
        })();

      default:
        return;
    }
  });
});
