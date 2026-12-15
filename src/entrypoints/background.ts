import { defineBackground } from 'wxt/sandbox';
import { browser } from 'wxt/browser';
import { buildMergedDoctorRecord } from '../lib/extraction/merger';
import { isDirectDetailLoadInvalid } from '../lib/resilience/block-detector';
import { sleepWithJitter } from '../lib/resilience/throttle';
import {
  addSkippedItem,
  clearAllDbData,
  getAllRecords,
  getAllSkippedItems,
  upsertRecord,
} from '../lib/storage/db';
import {
  formatErrorEntry,
  getRecentErrors,
  installGlobalErrorCapture,
  recordRecentError,
} from '../lib/storage/error-log';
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
  ReturnToListResult,
  ScanItemsResult,
} from '../lib/types/messages';
import type { SiteProfile } from '../lib/types/profile';
import type { SkippedItem } from '../lib/types/schema';

const WATCHDOG_ALARM = 'mde-job-watchdog';

export default defineBackground(() => {
  installGlobalErrorCapture('background');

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

  async function recordSkippedItem(item: SkippedItem): Promise<void> {
    await addSkippedItem(item);
    void recordRecentError(
      formatErrorEntry('extraction', `page ${item.pageNumber}: ${item.reason}`, item.timestamp)
    );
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

  interface TabLoadWaiter {
    wait: () => Promise<boolean>;
    cancel: () => void;
    hasStartedNavigation: () => boolean;
    waitForNavigationStart: (timeoutMs: number) => Promise<boolean>;
  }

  function prepareTabLoadWaiter(
    tabId: number,
    options: { timeoutMs?: number; requireHttpUrl?: boolean; initialUrl?: string } = {}
  ): TabLoadWaiter {
    const timeoutMs = options.timeoutMs ?? 15000;
    const requireHttpUrl = options.requireHttpUrl ?? false;
    const initialUrl = options.initialUrl;
    let startedNavigation = false;
    let completed = false;
    let settled = false;
    let resolveFn: ((ok: boolean) => void) | null = null;
    let navStartResolvers: Array<(started: boolean) => void> = [];
    let timer: ReturnType<typeof setTimeout> | null = null;

    const markNavStarted = () => {
      if (startedNavigation) return;
      startedNavigation = true;
      const pending = navStartResolvers;
      navStartResolvers = [];
      for (const r of pending) r(true);
    };

    const cleanup = () => {
      browser.tabs.onUpdated.removeListener(listener);
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (navStartResolvers.length > 0) {
        const pending = navStartResolvers;
        navStartResolvers = [];
        for (const r of pending) r(startedNavigation);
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

    const listener = (
      updatedId: number,
      info: { status?: string; url?: string },
      tab?: { url?: string; status?: string }
    ) => {
      if (updatedId !== tabId) return;
      const urlChanged = Boolean(initialUrl && info.url && info.url !== initialUrl);
      if (info.status === 'loading' || urlChanged) {
        markNavStarted();
      }
      const isComplete = info.status === 'complete' || (urlChanged && tab?.status === 'complete');
      if (!isComplete) return;
      if (requireHttpUrl && (!tab?.url || !/^https?:/i.test(tab.url))) return;
      markNavStarted();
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
          // Also inspect current tab in case a cross-URL / bfcache navigation already completed before wait()
          browser.tabs
            .get(tabId)
            .then((t) => {
              if (settled) return;
              if (t.status === 'loading') {
                markNavStarted();
                return;
              }
              const urlChanged = Boolean(initialUrl && t.url && t.url !== initialUrl);
              const urlOk = !requireHttpUrl || Boolean(t.url && /^https?:/i.test(t.url));
              if (urlChanged && t.status === 'complete' && urlOk) {
                markNavStarted();
                finish(true);
              }
            })
            .catch(() => finish(false));
        });
      },
      cancel: () => {
        settled = true;
        cleanup();
      },
      hasStartedNavigation: () => startedNavigation || settled,
      waitForNavigationStart: (startTimeoutMs: number) => {
        if (startedNavigation || settled) return Promise.resolve(true);
        return new Promise<boolean>((resolve) => {
          let done = false;
          const onStart = (started: boolean) => {
            if (done) return;
            done = true;
            clearTimeout(startTimer);
            resolve(started);
          };
          const startTimer = setTimeout(() => {
            navStartResolvers = navStartResolvers.filter((r) => r !== onStart);
            onStart(startedNavigation);
          }, startTimeoutMs);
          navStartResolvers.push(onStart);

          browser.tabs
            .get(tabId)
            .then((t) => {
              if (done) return;
              const urlChanged = Boolean(initialUrl && t.url && t.url !== initialUrl);
              if (t.status === 'loading' || urlChanged) {
                markNavStarted();
              }
            })
            .catch(() => {});
        });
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

  function finishPendingItem(state: JobState, fingerprint: string): void {
    if (state.currentPageItemCount > 0) {
      state.currentPageCompletedCount = Math.min(
        state.currentPageItemCount,
        state.currentPageCompletedCount + 1
      );
    } else {
      state.currentPageCompletedCount += 1;
    }
    if (!state.processedItemKeys.includes(fingerprint)) {
      state.processedItemKeys.push(fingerprint);
    }
    state.pendingItem = null;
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
      await recordSkippedItem({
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

    finishPendingItem(state, pending.fingerprint);
    if (abortSignal) {
      const latest = await loadJobState();
      if (!isRunningPhase(latest.phase)) {
        if (latest.phase !== 'IDLE') {
          latest.stats = state.stats;
          latest.processedItemKeys = state.processedItemKeys;
          latest.currentPageCompletedCount = state.currentPageCompletedCount;
          latest.pendingItem = null;
          await updateAndBroadcastState(latest);
        }
        await broadcastRecords();
        return;
      }
    }
    await broadcastRecords();
  }

  async function commitRunLoopState(state: JobState): Promise<boolean> {
    if (abortSignal) return false;
    const latest = await loadJobState();
    if (!isRunningPhase(latest.phase)) return false;
    await updateAndBroadcastState(state);
    return true;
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

  async function returnSourceTabToList(
    state: JobState,
    sourceTabId: number,
    detailUrl: string,
    profile?: SiteProfile
  ): Promise<void> {
    state.phase = 'RUNNING_RETURN_TO_LIST';
    if (!(await commitRunLoopState(state))) return;

    const returnWaiter = prepareTabLoadWaiter(sourceTabId, {
      timeoutMs: 15000,
      requireHttpUrl: true,
      initialUrl: detailUrl || undefined,
    });
    let returnRes: ReturnToListResult | null = null;
    let portClosed = false;
    try {
      returnRes = await sendToTab<ReturnToListResult>(
        sourceTabId,
        { type: 'RETURN_TO_LIST', profile, expectedListUrl: state.sourceListUrl || undefined },
        1
      );
    } catch {
      // Port closed on back navigation
      portClosed = true;
    }

    if (returnRes?.ok && !returnRes.navigating) {
      returnWaiter.cancel();
    } else if (portClosed || returnRes?.navigating || returnWaiter.hasStartedNavigation()) {
      await returnWaiter.wait();
    } else {
      returnWaiter.cancel();
    }

    // Safety fallback: if still stuck on the detail page URL, invoke browser tab history back once
    try {
      const afterTab = await browser.tabs.get(sourceTabId);
      if (
        detailUrl &&
        afterTab.url === detailUrl &&
        state.sourceListUrl &&
        detailUrl !== state.sourceListUrl &&
        typeof browser.tabs.goBack === 'function'
      ) {
        const goBackWaiter = prepareTabLoadWaiter(sourceTabId, {
          timeoutMs: 15000,
          requireHttpUrl: true,
          initialUrl: detailUrl,
        });
        await browser.tabs.goBack(sourceTabId);
        await goBackWaiter.wait();
      }
    } catch {
      // ignore if goBack unsupported or tab unavailable
    }

    state.needsPageRestore = true;
    state.restoreAttempts = 0;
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
          await commitRunLoopState(state);
          break;
        }
        const sourceTabId = state.sourceTabId;

        const profile = await getMatchedProfileForTab(sourceTabId);
        state.activeProfileId = profile?.id ?? null;

        if (state.phase === 'RUNNING_SCAN_PAGE') {
          state.statusMessage = `Scanning page ${Math.max(1, state.currentPage)} for directory entries...`;
          if (!(await commitRunLoopState(state))) break;

          let scan: ScanItemsResult;
          try {
            await waitForTabComplete(state.sourceTabId, 10000);
            if (abortSignal) break;
            scan = await sendToTab<ScanItemsResult>(state.sourceTabId, {
              type: 'SCAN_RESULT_ITEMS',
              profile,
              waitForItemsMs: 10000,
            });
          } catch (err) {
            state.phase = 'PAUSED_USER';
            state.statusMessage = `Unable to reach directory page: ${err instanceof Error ? err.message : 'content script error'}`;
            await commitRunLoopState(state);
            break;
          }

          if (abortSignal) break;

          if (scan.blockDetected) {
            state.phase = 'PAUSED_BLOCKED';
            state.pauseReason = scan.blockDetected;
            state.statusMessage = scan.blockDetected.message;
            await commitRunLoopState(state);
            break;
          }

          if (state.currentPage === 0) {
            state.currentPage = 1;
          }

          if (scan.items.length === 0) {
            // If we just returned from a detail page and are still stuck on a non-list URL, try returning once before stopping
            if (state.needsPageRestore && state.sourceListUrl && state.restoreAttempts === 0) {
              const curTab = await browser.tabs.get(sourceTabId).catch(() => null);
              if (curTab?.url && curTab.url !== state.sourceListUrl) {
                await returnSourceTabToList(state, sourceTabId, curTab.url, profile);
                state.restoreAttempts = 1;
                state.phase = 'RUNNING_SCAN_PAGE';
                if (!(await commitRunLoopState(state))) break;
                continue;
              }
            }

            state.phase = 'COMPLETED';
            state.statusMessage =
              state.stats.extracted > 0
                ? `Completed. Extracted ${state.stats.extracted} records.`
                : 'No directory items detected on this page.';
            await closeReusableDetailTab(state);
            await commitRunLoopState(state);
            break;
          }

          const processedSet = new Set(state.processedItemKeys);
          const unprocessedItems = scan.items.filter((item) => !processedSet.has(item.fingerprint));
          const nextItem = unprocessedItems[0];

          const scannedActivePage = scan.activePageNumber ?? null;
          const isOnExpectedPage =
            Boolean(
              state.targetPageFingerprint && scan.pageFingerprint === state.targetPageFingerprint
            ) ||
            (state.targetUiPageNumber !== null &&
              scannedActivePage !== null &&
              scannedActivePage === state.targetUiPageNumber);

          const isOnEarlierUiPage =
            state.targetUiPageNumber !== null &&
            scannedActivePage !== null &&
            scannedActivePage < state.targetUiPageNumber;

          const isCompletedEarlierPage = state.completedPageFingerprints.includes(
            scan.pageFingerprint
          );

          const looksResetAllProcessed =
            !nextItem &&
            Boolean(state.targetPageFingerprint) &&
            scan.pageFingerprint !== state.targetPageFingerprint &&
            (state.remainingOnPageBeforeClick > 1 || isCompletedEarlierPage || isOnEarlierUiPage);

          const maxRestoreSteps = Math.max(state.currentPage + 3, 10);
          const needsRestoreNow =
            state.needsPageRestore &&
            !isOnExpectedPage &&
            (isOnEarlierUiPage || isCompletedEarlierPage || looksResetAllProcessed);

          if (needsRestoreNow && state.restoreAttempts < maxRestoreSteps) {
            state.lastPageFingerprint = scan.pageFingerprint;
            state.phase = 'RUNNING_RESTORE_PAGE';
            const displayTarget = state.targetUiPageNumber ?? state.currentPage;
            state.statusMessage =
              scannedActivePage !== null
                ? `Site returned to page ${scannedActivePage}; restoring page ${displayTarget}...`
                : `Restoring page ${displayTarget}...`;
            if (!(await commitRunLoopState(state))) break;
            continue;
          }

          state.needsPageRestore = false;
          state.restoreAttempts = 0;
          state.sourceListUrl = scan.summary.url || state.sourceListUrl;
          state.currentPageItemCount = scan.items.length;
          state.currentPageHasNext = scan.summary.hasNext;
          state.currentPageCompletedCount = Math.max(0, scan.items.length - unprocessedItems.length);
          if (
            state.baselineItemsPerPage === null &&
            scan.items.length > 0 &&
            (scan.summary.hasNext || state.currentPage === 1)
          ) {
            state.baselineItemsPerPage = scan.items.length;
          }

          if (!scan.summary.hasNext) {
            state.detectedTotalPages = state.currentPage;
            state.totalPagesIsExact = true;
            state.detectedTotalItems = state.completedPagesItemTotal + scan.items.length;
          } else if (
            typeof scan.summary.detectedTotalPages === 'number' &&
            scan.summary.detectedTotalPages >= 1
          ) {
            const candidate = Math.max(state.currentPage, scan.summary.detectedTotalPages);
            const incomingExact = Boolean(scan.summary.totalPagesIsExact);
            if (
              state.detectedTotalPages === null ||
              incomingExact ||
              (!state.totalPagesIsExact && candidate > state.detectedTotalPages)
            ) {
              state.detectedTotalPages = candidate;
              state.totalPagesIsExact = incomingExact;
            }
            if (
              typeof scan.summary.detectedTotalItems === 'number' &&
              scan.summary.detectedTotalItems >= state.completedPagesItemTotal + scan.items.length
            ) {
              state.detectedTotalItems = scan.summary.detectedTotalItems;
            }
          }

          state.lastPageFingerprint = scan.pageFingerprint;
          state.targetPageFingerprint = scan.pageFingerprint;
          state.targetUiPageNumber = scannedActivePage;
          state.remainingOnPageBeforeClick = unprocessedItems.length;

          if (!nextItem) {
            if (
              scan.pageFingerprint &&
              !state.completedPageFingerprints.includes(scan.pageFingerprint)
            ) {
              state.completedPageFingerprints.push(scan.pageFingerprint);
            }
            state.targetPageFingerprint = '';
            state.targetUiPageNumber = null;
            state.remainingOnPageBeforeClick = 0;
            state.phase = 'RUNNING_ADVANCE_PAGE';
            state.statusMessage = `Page ${state.currentPage} finished. Checking pagination...`;
            if (!(await commitRunLoopState(state))) break;
            continue;
          }

          state.currentPageItemIndex = nextItem.indexOnPage + 1;
          state.pendingItem = nextItem;
          state.phase = 'RUNNING_EXTRACT_ITEM';
          state.statusMessage = `Page ${state.currentPage}: preparing item ${nextItem.indexOnPage + 1} of ${scan.items.length}...`;
          if (!(await commitRunLoopState(state))) break;
          continue;
        }

        if (state.phase === 'RUNNING_EXTRACT_ITEM') {
          const item = state.pendingItem;
          if (!item) {
            state.phase = 'RUNNING_SCAN_PAGE';
            if (!(await commitRunLoopState(state))) break;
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
          if (!(await commitRunLoopState(state))) break;

          let fellBackFromBackgroundTab = false;
          const useBackgroundTab =
            item.triggerKind === 'background-tab' &&
            Boolean(item.profileUrl) &&
            (item.preferredMode === 'background-tab' || !state.preferInteractiveDetail);

          // Pattern 1: Standard <a href> -> single reusable background tab
          if (useBackgroundTab && item.profileUrl) {
            try {
              const { tabId: detailTabId, waiter } = await ensureReusableDetailTab(
                state,
                item.profileUrl
              );
              if (abortSignal) break;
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
                await commitRunLoopState(state);
                break;
              }

              if (
                item.preferredMode === 'auto' &&
                isDirectDetailLoadInvalid(detail, item.profileUrl, item.sourcePageUrl)
              ) {
                await closeReusableDetailTab(state);
                fellBackFromBackgroundTab = true;
                state.statusMessage = `Page ${state.currentPage}: retrying ${item.summaryData.Name || `item ${item.indexOnPage + 1}`} via in-page link...`;
                if (!(await commitRunLoopState(state))) break;
              } else {
                await saveExtractedOrSkip(state, detail);
                state.phase = 'RUNNING_SCAN_PAGE';
                if (!(await commitRunLoopState(state))) break;
                continue;
              }
            } catch (err) {
              if (abortSignal) break;
              await recordSkippedItem({
                id: `skip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                timestamp: new Date().toISOString(),
                pageNumber: state.currentPage,
                sourcePageUrl: item.sourcePageUrl,
                profileUrl: item.profileUrl,
                summarySnippet: item.summarySnippet,
                reason: `Detail tab failed: ${err instanceof Error ? err.message : 'unknown error'}`,
              });
              state.stats.skippedOrErrors += 1;
              finishPendingItem(state, item.fingerprint);
              state.phase = 'RUNNING_SCAN_PAGE';
              await broadcastRecords();
              if (!(await commitRunLoopState(state))) break;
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

          const sourceTabBeforeClick = await browser.tabs.get(sourceTabId).catch(() => null);
          const sourceTabUrlBeforeClick = sourceTabBeforeClick?.url;
          const postbackWaiter = prepareTabLoadWaiter(sourceTabId, {
            timeoutMs: 20000,
            requireHttpUrl: true,
            initialUrl: sourceTabUrlBeforeClick,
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
              await commitRunLoopState(state);
              break;
            }
            if (
              fellBackFromBackgroundTab &&
              clickRes.detail &&
              !isDirectDetailLoadInvalid(clickRes.detail, item.profileUrl, item.sourcePageUrl)
            ) {
              state.preferInteractiveDetail = true;
            }
            await saveExtractedOrSkip(state, clickRes.detail);
            if (abortSignal) break;
            if (clickRes.outcome === 'spa_extracted') {
              if (clickRes.returnedToList === false) {
                await returnSourceTabToList(
                  state,
                  sourceTabId,
                  clickRes.detail?.url ?? '',
                  profile
                );
              } else {
                state.needsPageRestore = true;
                state.restoreAttempts = 0;
              }
            }
            state.phase = 'RUNNING_SCAN_PAGE';
            if (!(await commitRunLoopState(state))) break;
            continue;
          }

          let isSameTabNavigating = clickRes.outcome === 'navigating';
          let spawnedNewTabId: number | null = null;

          if (!isSameTabNavigating && clickRes.outcome === 'no_inpage_change') {
            if (postbackWaiter.hasStartedNavigation()) {
              isSameTabNavigating = true;
            } else {
              // Race JS-spawned tab (window.open) against a delayed same-tab navigation starting
              const raceWinner = await Promise.race([
                spawnedTabPromise.then((id) => ({ kind: 'tab' as const, id })),
                postbackWaiter.waitForNavigationStart(3000).then((started) => ({
                  kind: 'nav' as const,
                  started,
                })),
              ]);
              if (raceWinner.kind === 'nav' && raceWinner.started) {
                isSameTabNavigating = true;
              } else if (raceWinner.kind === 'tab' && raceWinner.id !== null) {
                spawnedNewTabId = raceWinner.id;
              } else if (postbackWaiter.hasStartedNavigation()) {
                isSameTabNavigating = true;
              } else {
                spawnedNewTabId = await spawnedTabPromise;
              }
            }

            if (!isSameTabNavigating && spawnedNewTabId === null) {
              const curTab = await browser.tabs.get(sourceTabId).catch(() => null);
              if (
                curTab?.status === 'loading' ||
                (sourceTabUrlBeforeClick && curTab?.url && curTab.url !== sourceTabUrlBeforeClick)
              ) {
                isSameTabNavigating = true;
              }
            }
          }

          if (isSameTabNavigating) {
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
              await commitRunLoopState(state);
              break;
            }
            if (
              fellBackFromBackgroundTab &&
              !isDirectDetailLoadInvalid(detail, item.profileUrl, item.sourcePageUrl)
            ) {
              state.preferInteractiveDetail = true;
            }
            await saveExtractedOrSkip(state, detail);
            if (abortSignal) break;
            await returnSourceTabToList(state, sourceTabId, detail.url, profile);
            state.phase = 'RUNNING_SCAN_PAGE';
            if (!(await commitRunLoopState(state))) break;
            continue;
          }

          postbackWaiter.cancel();
          spawnedCaptureSourceTabId = null;

          if (clickRes.outcome === 'no_inpage_change' && spawnedNewTabId !== null) {
            if (abortSignal) break;
            state.spawnedTabId = spawnedNewTabId;
            await saveJobState(state);
            await waitForSpawnedTabReady(spawnedNewTabId, 15000);
            if (abortSignal) break;

            const spawnedProfile = await getMatchedProfileForTab(spawnedNewTabId);
            const detail = await sendToTab<ExtractedDetailPayload>(spawnedNewTabId, {
              type: 'EXTRACT_DETAIL_PAGE',
              profile: spawnedProfile ?? profile,
            });

            if (detail.blockDetected) {
              state.phase = 'PAUSED_BLOCKED';
              state.pauseReason = detail.blockDetected;
              state.statusMessage = detail.blockDetected.message;
              await commitRunLoopState(state);
              break;
            }

            if (
              fellBackFromBackgroundTab &&
              !isDirectDetailLoadInvalid(detail, item.profileUrl, item.sourcePageUrl)
            ) {
              state.preferInteractiveDetail = true;
            }

            await saveExtractedOrSkip(state, detail);
            state.spawnedTabId = null;
            try {
              await browser.tabs.remove(spawnedNewTabId);
            } catch {
              // ignore
            }
            try {
              await browser.tabs.update(sourceTabId, { active: true });
            } catch {
              // ignore
            }
            state.phase = 'RUNNING_SCAN_PAGE';
            if (!(await commitRunLoopState(state))) break;
            continue;
          }

          // Fallback: save summary row if valid Name exists, else record skip
          await saveExtractedOrSkip(state, undefined);
          state.phase = 'RUNNING_SCAN_PAGE';
          if (!(await commitRunLoopState(state))) break;
          continue;
        }

        if (state.phase === 'RUNNING_WAIT_DETAIL' || state.phase === 'RUNNING_RETURN_TO_LIST') {
          // Recovery path if service worker woke up after a postback reload on sourceTabId
          await waitForTabComplete(state.sourceTabId, 10000);
          if (abortSignal) break;
          if (state.phase === 'RUNNING_WAIT_DETAIL' && state.pendingItem) {
            const detail = await sendToTab<ExtractedDetailPayload>(state.sourceTabId, {
              type: 'EXTRACT_DETAIL_PAGE',
              profile,
            });
            if (detail.blockDetected) {
              state.phase = 'PAUSED_BLOCKED';
              state.pauseReason = detail.blockDetected;
              state.statusMessage = detail.blockDetected.message;
              await commitRunLoopState(state);
              break;
            }
            await saveExtractedOrSkip(state, detail);
            if (abortSignal) break;
            await returnSourceTabToList(state, state.sourceTabId, detail.url, profile);
          } else {
            state.needsPageRestore = true;
            state.restoreAttempts = 0;
          }
          state.phase = 'RUNNING_SCAN_PAGE';
          if (!(await commitRunLoopState(state))) break;
          continue;
        }

        if (state.phase === 'RUNNING_RESTORE_PAGE') {
          const okDelay = await sleepWithJitter(
            Math.min(state.config.minDelayMs, 200),
            Math.min(state.config.maxDelayMs, 400),
            () => abortSignal
          );
          state = await loadJobState();
          if (!okDelay || !isRunningPhase(state.phase)) break;

          state.restoreAttempts += 1;
          state.phase = 'RUNNING_WAIT_RESTORE_PAGE';
          const displayTarget = state.targetUiPageNumber ?? state.currentPage;
          state.statusMessage = `Restoring page ${displayTarget} (attempt ${state.restoreAttempts})...`;
          if (!(await commitRunLoopState(state))) break;

          const tabBeforeRestore = await browser.tabs.get(sourceTabId).catch(() => null);
          const restoreWaiter = prepareTabLoadWaiter(sourceTabId, {
            timeoutMs: 15000,
            requireHttpUrl: true,
            initialUrl: tabBeforeRestore?.url,
          });
          let navRes: AdvancePaginationResult;
          try {
            navRes = await sendToTab<AdvancePaginationResult>(
              sourceTabId,
              {
                type: 'NAVIGATE_TO_PAGE',
                profile,
                targetPageNumber: state.targetUiPageNumber,
                previousFingerprint: state.lastPageFingerprint,
              },
              1
            );
          } catch {
            navRes = { outcome: 'navigating' };
          }

          if (
            navRes.outcome === 'navigating' ||
            (navRes.outcome === 'no_change' && restoreWaiter.hasStartedNavigation())
          ) {
            await restoreWaiter.wait();
            state = await loadJobState();
            if (abortSignal || !isRunningPhase(state.phase)) break;
            state.phase = 'RUNNING_SCAN_PAGE';
            if (!(await commitRunLoopState(state))) break;
            continue;
          }
          restoreWaiter.cancel();

          if (navRes.outcome === 'advanced') {
            state.phase = 'RUNNING_SCAN_PAGE';
            if (!(await commitRunLoopState(state))) break;
            continue;
          }

          if (navRes.outcome === 'no_control') {
            state.needsPageRestore = false;
            state.restoreAttempts = 0;
            state.phase = 'RUNNING_SCAN_PAGE';
            if (!(await commitRunLoopState(state))) break;
            continue;
          }

          // no_change or error: brief pause and re-scan so slow async results or a retry can succeed
          await new Promise((r) => setTimeout(r, 400));
          state.phase = 'RUNNING_SCAN_PAGE';
          if (!(await commitRunLoopState(state))) break;
          continue;
        }

        if (state.phase === 'RUNNING_WAIT_RESTORE_PAGE') {
          // Recovery if SW slept while a postback page restoration reloaded
          await waitForTabComplete(state.sourceTabId, 12000);
          state.phase = 'RUNNING_SCAN_PAGE';
          if (!(await commitRunLoopState(state))) break;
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
            await commitRunLoopState(state);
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
          if (!(await commitRunLoopState(state))) break;

          const tabBeforeNext = await browser.tabs.get(sourceTabId).catch(() => null);
          const nextPageWaiter = prepareTabLoadWaiter(sourceTabId, {
            timeoutMs: 15000,
            requireHttpUrl: true,
            initialUrl: tabBeforeNext?.url,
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

          if (
            adv.outcome === 'navigating' ||
            (adv.outcome === 'no_change' && nextPageWaiter.hasStartedNavigation())
          ) {
            await nextPageWaiter.wait();
            state = await loadJobState();
            if (abortSignal || !isRunningPhase(state.phase)) break;
            if (adv.kind !== 'load-more') {
              state.completedPagesItemTotal += state.currentPageItemCount;
            }
            state.currentPage += 1;
            state.currentPageCompletedCount = 0;
            state.currentPageItemCount = 0;
            state.currentPageItemIndex = 0;
            state.needsPageRestore = false;
            state.restoreAttempts = 0;
            state.targetPageFingerprint = '';
            state.targetUiPageNumber = null;
            state.phase = 'RUNNING_SCAN_PAGE';
            if (!(await commitRunLoopState(state))) break;
            continue;
          }
          nextPageWaiter.cancel();

          if (adv.outcome === 'advanced') {
            if (adv.kind !== 'load-more') {
              state.completedPagesItemTotal += state.currentPageItemCount;
            }
            state.currentPage += 1;
            state.currentPageCompletedCount = 0;
            state.currentPageItemCount = 0;
            state.currentPageItemIndex = 0;
            state.needsPageRestore = false;
            state.restoreAttempts = 0;
            state.targetPageFingerprint = '';
            state.targetUiPageNumber = null;
            state.phase = 'RUNNING_SCAN_PAGE';
            if (!(await commitRunLoopState(state))) break;
            continue;
          }

          // no_control, no_change, or error -> stop gracefully
          state.detectedTotalPages = state.currentPage;
          state.totalPagesIsExact = true;
          state.detectedTotalItems = state.completedPagesItemTotal + state.currentPageItemCount;
          state.phase = 'COMPLETED';
          state.statusMessage =
            adv.outcome === 'no_control'
              ? `Completed on page ${state.currentPage} (no further pages).`
              : `Completed on page ${state.currentPage} (page results unchanged).`;
          await closeReusableDetailTab(state);
          await commitRunLoopState(state);
          break;
        }

        if (state.phase === 'RUNNING_WAIT_NEXT_PAGE') {
          // Recovery if SW slept while postback pagination reloaded
          await waitForTabComplete(state.sourceTabId, 12000);
          if (abortSignal) break;
          state.completedPagesItemTotal += state.currentPageItemCount;
          state.currentPage += 1;
          state.currentPageCompletedCount = 0;
          state.currentPageItemCount = 0;
          state.currentPageItemIndex = 0;
          state.needsPageRestore = false;
          state.restoreAttempts = 0;
          state.targetPageFingerprint = '';
          state.targetUiPageNumber = null;
          state.phase = 'RUNNING_SCAN_PAGE';
          if (!(await commitRunLoopState(state))) break;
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
        state.phase === 'RUNNING_WAIT_RESTORE_PAGE' ||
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

      case 'GET_RECENT_ERRORS':
        return getRecentErrors();

      case 'RECORD_RUNTIME_ERROR':
        return typeof msg.entry === 'string' && msg.entry.trim()
          ? recordRecentError(msg.entry).then(() => ({ ok: true }))
          : Promise.resolve({ ok: false });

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
          abortSignal = true;
          let guard = 0;
          while (runnerActive && guard < 20) {
            await new Promise((r) => setTimeout(r, 50));
            guard++;
          }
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
            state.needsPageRestore = false;
            state.restoreAttempts = 0;
            state.targetPageFingerprint = '';
            state.targetUiPageNumber = null;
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
