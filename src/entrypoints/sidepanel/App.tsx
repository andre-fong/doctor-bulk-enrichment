import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGroup, MotionConfig } from 'motion/react';
import { browser } from 'wxt/browser';
import { serializeRecordsToCsv } from '../../lib/export/csv';
import { isHttpUrl } from '../../lib/bug-report/client';
import { getRecentErrors } from '../../lib/storage/error-log';
import {
  createInitialJobState,
  DEFAULT_JOB_CONFIG,
  isRunningPhase,
  type JobConfig,
  type JobState,
  type PageDetectionSummary,
} from '../../lib/types/job';
import type { BgBroadcastMessage, PickerMode } from '../../lib/types/messages';
import type { SiteProfile } from '../../lib/types/profile';
import type { DoctorRecord, SkippedItem } from '../../lib/types/schema';
import { BugReportView } from './components/BugReportView';
import { CompletedView } from './components/CompletedView';
import { ExtractingView, type PendingOrbitSlot } from './components/ExtractingView';
import { SettingsView } from './components/SettingsView';
import { SetupView } from './components/SetupView';
import { MAX_ORBIT_WAVE_SIZE } from './utils/orbitLayout';
import {
  absorbActiveWaves,
  advanceWaveForScannedDoctor,
  computeWaveCapacity,
  formatDoctorDisplayName,
  getDoctorInitials,
  type ActiveOrbitWave,
} from './utils/waveState';

const DEBUG_STORAGE_KEY = 'mde_debug_mode';
const ABSORB_CLEANUP_MS = 860;
const LAUNCH_MORPH_MS = 520;

type ActiveView = 'setup' | 'extracting' | 'completed' | 'settings';

function readInitialDebugMode(): boolean {
  try {
    return window.localStorage.getItem(DEBUG_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

async function resolveTargetTab(): Promise<{ id: number; url: string } | null> {
  const params = new URLSearchParams(window.location.search);
  const explicitId = params.get('tabId');
  if (explicitId && /^\d+$/.test(explicitId)) {
    try {
      const t = await browser.tabs.get(Number(explicitId));
      if (t.id !== undefined) return { id: t.id, url: t.url ?? '' };
    } catch {
      // fall through
    }
  }

  const tabs = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  const active = tabs.find(
    (t) => t.id !== undefined && t.url && /^https?:/i.test(t.url)
  );
  if (active && active.id !== undefined) {
    return { id: active.id, url: active.url ?? '' };
  }

  const allHttpTabs = await browser.tabs.query({});
  const fallback = allHttpTabs.find((t) => t.id !== undefined && t.url && /^https?:/i.test(t.url));
  return fallback && fallback.id !== undefined
    ? { id: fallback.id, url: fallback.url ?? '' }
    : null;
}

async function resolveActiveTabHttpUrl(): Promise<string> {
  try {
    const params = new URLSearchParams(window.location.search);
    const explicitId = params.get('tabId');
    if (explicitId && /^\d+$/.test(explicitId)) {
      const tab = await browser.tabs.get(Number(explicitId));
      return tab.url && isHttpUrl(tab.url) ? tab.url : '';
    }

    const tabs = await browser.tabs.query({ active: true, lastFocusedWindow: true });
    const activeUrl = tabs[0]?.url;
    return activeUrl && isHttpUrl(activeUrl) ? activeUrl : '';
  } catch {
    return '';
  }
}

export default function App() {
  const [tabInfo, setTabInfo] = useState<{ id: number; url: string } | null>(null);
  const [state, setState] = useState<JobState>(() => createInitialJobState());
  const [config, setConfig] = useState<JobConfig>(DEFAULT_JOB_CONFIG);
  const [summary, setSummary] = useState<PageDetectionSummary | null>(null);
  const [scanning, setScanning] = useState(false);
  const [highlightEnabled, setHighlightEnabled] = useState(false);
  const [records, setRecords] = useState<DoctorRecord[]>([]);
  const [skipped, setSkipped] = useState<SkippedItem[]>([]);
  const [profiles, setProfiles] = useState<SiteProfile[]>([]);
  const [permissionWarning, setPermissionWarning] = useState(false);

  const [debugMode, setDebugMode] = useState<boolean>(readInitialDebugMode);
  const [viewOverride, setViewOverride] = useState<'setup' | 'completed' | 'settings' | null>(null);
  const [settingsReturnView, setSettingsReturnView] = useState<'setup' | 'extracting' | 'completed'>('setup');
  const [bugReportOpen, setBugReportOpen] = useState(false);
  const [bugReportInitialUrl, setBugReportInitialUrl] = useState('');
  const [bugReportErrors, setBugReportErrors] = useState<string[]>([]);

  // Orbital wave animation state driven by real background extraction events
  const [activeWaves, setActiveWaves] = useState<ActiveOrbitWave[]>([]);
  const [pageScannedCount, setPageScannedCount] = useState(0);
  const [isLaunching, setIsLaunching] = useState(false);
  const [latestDoctorName, setLatestDoctorName] = useState<string | null>(null);

  const tabInfoRef = useRef(tabInfo);
  const stateRef = useRef(state);
  const seenRecordIdsRef = useRef<Set<string>>(new Set());
  const pageScannedCountRef = useRef(0);
  const lastPageRef = useRef(0);
  const isLaunchingRef = useRef(false);
  const launchTimerRef = useRef<number | null>(null);
  const cleanupTimersRef = useRef<number[]>([]);
  const scheduledRemovalIdsRef = useRef<Set<string>>(new Set());
  const completedPendingFingerprintsRef = useRef<Set<string>>(new Set());
  const openingBugReportRef = useRef(false);

  useEffect(() => {
    tabInfoRef.current = tabInfo;
  }, [tabInfo]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const clearLaunchTimer = useCallback(() => {
    if (launchTimerRef.current !== null) {
      window.clearTimeout(launchTimerRef.current);
      launchTimerRef.current = null;
    }
  }, []);

  const clearCleanupTimers = useCallback(() => {
    cleanupTimersRef.current.forEach((id) => window.clearTimeout(id));
    cleanupTimersRef.current = [];
    scheduledRemovalIdsRef.current.clear();
  }, []);

  useEffect(() => {
    for (const wave of activeWaves) {
      if (wave.absorbing && !scheduledRemovalIdsRef.current.has(wave.waveId)) {
        scheduledRemovalIdsRef.current.add(wave.waveId);
        const waveId = wave.waveId;
        const id = window.setTimeout(() => {
          scheduledRemovalIdsRef.current.delete(waveId);
          setActiveWaves((prev) => prev.filter((w) => w.waveId !== waveId));
          cleanupTimersRef.current = cleanupTimersRef.current.filter((t) => t !== id);
        }, ABSORB_CLEANUP_MS);
        cleanupTimersRef.current.push(id);
      }
    }
  }, [activeWaves]);

  useEffect(() => {
    return () => {
      clearLaunchTimer();
      clearCleanupTimers();
    };
  }, [clearLaunchTimer, clearCleanupTimers]);

  const scanTab = useCallback(async (tabId: number) => {
    setScanning(true);
    setPermissionWarning(false);
    try {
      const res = (await browser.runtime.sendMessage({
        type: 'SCAN_TAB',
        tabId,
      })) as PageDetectionSummary;
      setSummary(res);
    } catch {
      setSummary({
        url: '',
        containerType: 'none',
        itemCount: 0,
        hasNext: false,
        nextKind: 'none',
        nextLabel: '',
        confidence: 0,
      });
      setPermissionWarning(true);
    } finally {
      setScanning(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    const [jobState, recs, skipList, profList, resolvedTab] = await Promise.all([
      browser.runtime.sendMessage({ type: 'GET_STATE' }) as Promise<JobState>,
      browser.runtime.sendMessage({ type: 'GET_RECORDS' }) as Promise<DoctorRecord[]>,
      browser.runtime.sendMessage({ type: 'GET_SKIPPED' }) as Promise<SkippedItem[]>,
      browser.runtime.sendMessage({ type: 'GET_PROFILES' }) as Promise<SiteProfile[]>,
      resolveTargetTab(),
    ]);

    if (jobState) {
      setState(jobState);
      stateRef.current = jobState;
      setConfig(jobState.config);
      lastPageRef.current = jobState.currentPage;
      const initialScanned = jobState.currentPageCompletedCount || jobState.currentPageItemIndex;
      pageScannedCountRef.current = initialScanned;
      setPageScannedCount(initialScanned);
    }
    if (Array.isArray(recs)) {
      seenRecordIdsRef.current = new Set(recs.map((r) => r.id));
      setRecords(recs);
    }
    if (Array.isArray(skipList)) setSkipped(skipList);
    if (Array.isArray(profList)) setProfiles(profList);
    setTabInfo(resolvedTab);

    if (resolvedTab) {
      await scanTab(resolvedTab.id);
    }
  }, [scanTab]);

  useEffect(() => {
    void refreshAll();

    const msgListener = (raw: unknown) => {
      const msg = raw as BgBroadcastMessage;
      if (!msg || typeof msg !== 'object' || !('type' in msg)) return;

      if (msg.type === 'JOB_STATE_UPDATED') {
        const nextState = msg.state;
        if (!nextState.pendingItem) {
          completedPendingFingerprintsRef.current.clear();
        }
        setState(nextState);
        stateRef.current = nextState;
        setConfig(nextState.config);

        if (nextState.currentPage > lastPageRef.current) {
          if (lastPageRef.current > 0) {
            setActiveWaves((prev) => absorbActiveWaves(prev).nextWaves);
          }
          lastPageRef.current = nextState.currentPage;
          pageScannedCountRef.current = 0;
          setPageScannedCount(0);
        }

        if (
          nextState.phase === 'RUNNING_ADVANCE_PAGE' ||
          nextState.phase === 'RUNNING_WAIT_NEXT_PAGE' ||
          nextState.phase === 'COMPLETED' ||
          nextState.phase === 'STOPPED'
        ) {
          setActiveWaves((prev) => absorbActiveWaves(prev).nextWaves);
        }

        if (nextState.phase === 'IDLE') {
          clearLaunchTimer();
          clearCleanupTimers();
          isLaunchingRef.current = false;
          setIsLaunching(false);
          setActiveWaves([]);
          setPageScannedCount(0);
          pageScannedCountRef.current = 0;
          lastPageRef.current = 0;
          completedPendingFingerprintsRef.current.clear();
          setLatestDoctorName(null);
        }
      } else if (msg.type === 'RECORDS_UPDATED') {
        const incoming = msg.records;
        const newlyAdded = incoming.filter((r) => !seenRecordIdsRef.current.has(r.id));
        for (const r of incoming) {
          seenRecordIdsRef.current.add(r.id);
        }

        setRecords(incoming);
        setSkipped(msg.skipped);

        const curState = stateRef.current;
        const activelyExtracting =
          isLaunchingRef.current ||
          isRunningPhase(curState.phase) ||
          curState.phase === 'PAUSED_USER' ||
          curState.phase === 'PAUSED_BLOCKED';

        if (newlyAdded.length > 0 && activelyExtracting) {
          if (curState.pendingItem?.fingerprint) {
            completedPendingFingerprintsRef.current.add(curState.pendingItem.fingerprint);
          }
          const absPage = Math.max(1, curState.currentPage);
          const pageTotal = curState.currentPageItemCount;
          const baseIndex = pageScannedCountRef.current;
          const nextPageScannedCount = baseIndex + newlyAdded.length;

          pageScannedCountRef.current = nextPageScannedCount;
          setPageScannedCount(nextPageScannedCount);
          setLatestDoctorName(newlyAdded[newlyAdded.length - 1]?.core.Name || null);

          setActiveWaves((prevWaves) => {
            let working = prevWaves;
            newlyAdded.forEach((rec, offset) => {
              const res = advanceWaveForScannedDoctor(
                working,
                {
                  id: rec.id,
                  name: rec.core.Name || 'Doctor',
                  initials: getDoctorInitials(rec.core.Name),
                },
                baseIndex + offset,
                pageTotal,
                absPage,
                MAX_ORBIT_WAVE_SIZE
              );
              working = res.nextWaves;
            });
            return working;
          });
        }
      } else if (msg.type === 'DETECTION_UPDATED') {
        setSummary(msg.summary);
      } else if (msg.type === 'PROFILES_UPDATED') {
        setProfiles(msg.profiles);
        const curTab = tabInfoRef.current;
        if (curTab && !isRunningPhase(stateRef.current.phase)) {
          void scanTab(curTab.id);
        }
      }
    };

    browser.runtime.onMessage.addListener(msgListener);

    const onActivated = async () => {
      const resolved = await resolveTargetTab();
      setTabInfo(resolved);
      if (resolved) {
        setHighlightEnabled(false);
        await scanTab(resolved.id);
      }
    };

    const onTabUpdated = async (
      updatedId: number,
      info: { status?: string }
    ) => {
      const curTab = tabInfoRef.current;
      if (info.status === 'complete' && curTab && updatedId === curTab.id) {
        const resolved = await resolveTargetTab();
        setTabInfo(resolved);
        if (resolved && !isRunningPhase(stateRef.current.phase)) {
          await scanTab(resolved.id);
        }
      }
    };

    browser.tabs.onActivated.addListener(onActivated);
    browser.tabs.onUpdated.addListener(onTabUpdated);

    return () => {
      browser.runtime.onMessage.removeListener(msgListener);
      browser.tabs.onActivated.removeListener(onActivated);
      browser.tabs.onUpdated.removeListener(onTabUpdated);
    };
  }, [clearCleanupTimers, clearLaunchTimer, refreshAll, scanTab]);

  const handleConfigChange = async (nextConfig: JobConfig) => {
    setConfig(nextConfig);
    await browser.runtime.sendMessage({ type: 'UPDATE_CONFIG', config: nextConfig });
  };

  const handleToggleDebug = () => {
    setDebugMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(DEBUG_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  };

  const handleSaveSettings = async (nextConfig: JobConfig, nextDebug: boolean) => {
    setDebugMode(nextDebug);
    try {
      window.localStorage.setItem(DEBUG_STORAGE_KEY, String(nextDebug));
    } catch {
      // Ignore storage restrictions
    }
    await handleConfigChange(nextConfig);
    setViewOverride(settingsReturnView === 'extracting' ? null : settingsReturnView);
  };

  const handleToggleHighlight = async () => {
    if (!tabInfo) return;
    const next = !highlightEnabled;
    setHighlightEnabled(next);
    await browser.runtime.sendMessage({
      type: 'TOGGLE_HIGHLIGHT',
      tabId: tabInfo.id,
      enabled: next,
    });
  };

  const handleStartPicker = async (mode: PickerMode) => {
    if (!tabInfo) return;
    setHighlightEnabled(false);
    await browser.runtime.sendMessage({
      type: 'START_PICKER',
      tabId: tabInfo.id,
      mode,
    });
  };

  const handleStart = async () => {
    const resolved = tabInfo ?? (await resolveTargetTab());
    if (!resolved) return;

    clearLaunchTimer();
    clearCleanupTimers();
    setHighlightEnabled(false);
    setActiveWaves([]);
    setPageScannedCount(0);
    pageScannedCountRef.current = 0;
    lastPageRef.current = 0;
    completedPendingFingerprintsRef.current.clear();
    setLatestDoctorName(null);
    setViewOverride(null);

    isLaunchingRef.current = true;
    setIsLaunching(true);
    launchTimerRef.current = window.setTimeout(() => {
      isLaunchingRef.current = false;
      setIsLaunching(false);
    }, LAUNCH_MORPH_MS);

    await browser.runtime
      .sendMessage({
        type: 'TOGGLE_HIGHLIGHT',
        tabId: resolved.id,
        enabled: false,
      })
      .catch(() => {});

    await browser.runtime.sendMessage({
      type: 'START_JOB',
      tabId: resolved.id,
      config,
    });
  };

  const handleClearSession = async () => {
    clearLaunchTimer();
    clearCleanupTimers();
    isLaunchingRef.current = false;
    setIsLaunching(false);
    setActiveWaves([]);
    setPageScannedCount(0);
    pageScannedCountRef.current = 0;
    lastPageRef.current = 0;
    seenRecordIdsRef.current.clear();
    completedPendingFingerprintsRef.current.clear();
    setLatestDoctorName(null);
    setViewOverride(null);
    await browser.runtime.sendMessage({ type: 'CLEAR_SESSION' });
  };

  const handleRequestHostAccess = async () => {
    try {
      const granted = await browser.permissions.request({ origins: ['<all_urls>'] });
      if (granted && tabInfo) {
        await scanTab(tabInfo.id);
      }
    } catch {
      // ignore if unsupported
    }
  };

  let hostname = '';
  try {
    hostname = tabInfo?.url ? new URL(tabInfo.url).hostname : '';
  } catch {
    hostname = '';
  }

  const handleExportCsv = () => {
    const csv = serializeRecordsToCsv(records, config.includeMetadata);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const hostPart = hostname ? hostname.replace(/[^a-z0-9.-]/gi, '_') : 'directory';
    a.download = `medical-directory-${hostPart}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const matchedProfile = useMemo(() => {
    if (summary?.matchedProfileId) {
      return profiles.find((p) => p.id === summary.matchedProfileId);
    }
    if (state.activeProfileId) {
      return profiles.find((p) => p.id === state.activeProfileId);
    }
    return undefined;
  }, [profiles, state.activeProfileId, summary?.matchedProfileId]);

  const siteProfileDisplay =
    summary?.matchedProfileName || matchedProfile?.name || hostname || 'No active web page';

  const activeView: ActiveView = useMemo(() => {
    if (viewOverride === 'settings') return 'settings';
    if (
      isRunningPhase(state.phase) ||
      state.phase === 'PAUSED_USER' ||
      state.phase === 'PAUSED_BLOCKED'
    ) {
      return 'extracting';
    }
    if (state.phase === 'COMPLETED') {
      return viewOverride === 'setup' ? 'setup' : 'completed';
    }
    if (state.phase === 'STOPPED') {
      if (viewOverride === 'setup') return 'setup';
      return records.length > 0 ? 'completed' : 'setup';
    }
    return viewOverride === 'completed' ? 'completed' : 'setup';
  }, [records.length, state.phase, viewOverride]);

  const openSettingsFrom = (origin: 'setup' | 'extracting' | 'completed') => {
    setSettingsReturnView(origin);
    setViewOverride('settings');
  };

  const openBugReport = useCallback(async () => {
    if (openingBugReportRef.current) return;
    openingBugReportRef.current = true;
    try {
      const [url, errs] = await Promise.all([
        resolveActiveTabHttpUrl(),
        (browser.runtime.sendMessage({ type: 'GET_RECENT_ERRORS' }) as Promise<string[]>).catch(
          () => getRecentErrors()
        ),
      ]);
      setBugReportInitialUrl(url);
      setBugReportErrors(Array.isArray(errs) ? errs : []);
      setBugReportOpen(true);
    } finally {
      openingBugReportRef.current = false;
    }
  }, []);

  const userCap = config.allPages ? Math.max(1, config.allPagesCap) : Math.max(1, config.maxPages);
  const currentPage = Math.max(1, state.currentPage);
  const pageTotalCount = Math.max(state.currentPageItemCount, pageScannedCount);
  const pageCompletedCount = Math.min(
    pageTotalCount,
    Math.max(pageScannedCount, state.currentPageCompletedCount)
  );
  const totalWavesOnPage = Math.max(
    1,
    Math.ceil(Math.max(1, pageTotalCount) / MAX_ORBIT_WAVE_SIZE)
  );
  const currentWaveIndex = Math.min(
    totalWavesOnPage - 1,
    Math.floor(Math.max(0, pageScannedCount - 1) / MAX_ORBIT_WAVE_SIZE)
  );

  const detectedPages =
    state.detectedTotalPages ??
    (state.currentPage <= 1 ? (summary?.detectedTotalPages ?? null) : null);

  const effectiveTargetPages: number | null =
    detectedPages !== null
      ? Math.min(userCap, Math.max(currentPage, detectedPages))
      : config.allPages
        ? null
        : userCap;

  const isIndeterminate = state.phase !== 'COMPLETED' && effectiveTargetPages === null;

  const progressPercent = useMemo(() => {
    if (state.phase === 'COMPLETED') return 100;
    if (isIndeterminate || effectiveTargetPages === null) return 0;

    const processedInRun = state.completedPagesItemTotal + pageCompletedCount;
    const isFinalKnownPage =
      currentPage >= effectiveTargetPages ||
      (!state.currentPageHasNext && state.currentPageItemCount > 0);

    if (isFinalKnownPage) {
      if (state.currentPageItemCount > 0) {
        const totalItemsTarget = Math.max(1, state.completedPagesItemTotal + pageTotalCount);
        return Math.min(100, Math.round((processedInRun / totalItemsTarget) * 100));
      }
      // Last page has not finished scanning its item count yet: hold smooth estimate so bar doesn't flicker to 100%
      const fallbackPerPage = Math.max(1, state.baselineItemsPerPage ?? 1);
      const estimatedTotal =
        state.detectedTotalItems !== null &&
        detectedPages !== null &&
        userCap >= detectedPages
          ? Math.max(processedInRun + 1, state.detectedTotalItems)
          : Math.max(processedInRun + 1, state.completedPagesItemTotal + fallbackPerPage);
      return Math.min(99, Math.round((processedInRun / estimatedTotal) * 100));
    }

    if (
      state.detectedTotalItems !== null &&
      detectedPages !== null &&
      userCap >= detectedPages
    ) {
      const totalItemsTarget = Math.max(processedInRun, state.detectedTotalItems, 1);
      return Math.min(99, Math.round((processedInRun / totalItemsTarget) * 100));
    }

    const perPage = Math.max(1, state.baselineItemsPerPage ?? pageTotalCount);
    const remainingPages = Math.max(0, effectiveTargetPages - currentPage);
    const estimatedTotalItems = Math.max(
      1,
      state.completedPagesItemTotal + pageTotalCount + remainingPages * perPage
    );
    return Math.min(99, Math.round((processedInRun / estimatedTotalItems) * 100));
  }, [
    currentPage,
    detectedPages,
    effectiveTargetPages,
    isIndeterminate,
    pageCompletedCount,
    pageTotalCount,
    state.baselineItemsPerPage,
    state.completedPagesItemTotal,
    state.currentPageHasNext,
    state.currentPageItemCount,
    state.detectedTotalItems,
    state.phase,
    userCap,
  ]);

  const pendingSlot: PendingOrbitSlot | null = useMemo(() => {
    const isScanningDoctor =
      state.phase === 'RUNNING_EXTRACT_ITEM' ||
      state.phase === 'RUNNING_WAIT_DETAIL' ||
      state.phase === 'RUNNING_EXTRACT_DETAIL' ||
      state.phase === 'RUNNING_RETURN_TO_LIST';

    if (isLaunching || !isScanningDoctor || !state.pendingItem) return null;
    if (completedPendingFingerprintsRef.current.has(state.pendingItem.fingerprint)) {
      return null;
    }

    const slotIndex = pageScannedCount;
    const waveIndex = Math.floor(slotIndex / MAX_ORBIT_WAVE_SIZE);
    const indexInWave = slotIndex % MAX_ORBIT_WAVE_SIZE;
    const waveId = `p${currentPage}-w${waveIndex}`;
    const seed = currentPage * 100 + waveIndex + 1;
    const capacity = computeWaveCapacity(
      waveIndex,
      pageTotalCount,
      indexInWave + 1,
      MAX_ORBIT_WAVE_SIZE
    );
    const label = formatDoctorDisplayName(
      state.pendingItem.summaryData.Name,
      `doctor #${state.currentPageItemIndex || slotIndex + 1}`
    );

    return {
      key: `${waveId}-${state.pendingItem.fingerprint}`,
      waveId,
      waveIndex,
      indexInWave,
      seed,
      capacity,
      label,
    };
  }, [
    currentPage,
    isLaunching,
    pageScannedCount,
    pageTotalCount,
    state.currentPageItemIndex,
    state.pendingItem,
    state.phase,
  ]);

  useEffect(() => {
    if (!pendingSlot) return;
    setActiveWaves((prev) => {
      const hasEarlierNonAbsorbing = prev.some(
        (w) => !w.absorbing && w.waveId !== pendingSlot.waveId
      );
      if (!hasEarlierNonAbsorbing) return prev;
      return prev.map((w) =>
        !w.absorbing && w.waveId !== pendingSlot.waveId ? { ...w, absorbing: true } : w
      );
    });
  }, [pendingSlot]);

  const { statusTitle, statusSub } = useMemo(() => {
    if (isLaunching) {
      return {
        statusTitle: 'Starting extraction...',
        statusSub: 'Connecting to doctor profiles on page 1',
      };
    }
    if (state.phase === 'PAUSED_BLOCKED') {
      return {
        statusTitle: 'Verification needed',
        statusSub: 'Solve the challenge on the webpage, then resume',
      };
    }
    if (state.phase === 'PAUSED_USER') {
      return {
        statusTitle: 'Extraction paused',
        statusSub: 'Ready whenever you want to continue or finish',
      };
    }
    if (state.phase === 'RUNNING_ADVANCE_PAGE' || state.phase === 'RUNNING_WAIT_NEXT_PAGE') {
      return {
        statusTitle: `Opening page ${currentPage + 1}...`,
        statusSub: 'Navigating to the next results page',
      };
    }
    if (state.phase === 'RUNNING_RESTORE_PAGE' || state.phase === 'RUNNING_WAIT_RESTORE_PAGE') {
      return {
        statusTitle: `Restoring page ${state.targetUiPageNumber ?? currentPage}...`,
        statusSub: 'Returning to the active directory page',
      };
    }
    if (
      state.phase === 'RUNNING_WAIT_DETAIL' ||
      state.phase === 'RUNNING_EXTRACT_DETAIL' ||
      state.phase === 'RUNNING_EXTRACT_ITEM'
    ) {
      const fallbackLabel =
        state.currentPageItemIndex > 0 ? `doctor #${state.currentPageItemIndex}` : 'profile';
      const targetName = formatDoctorDisplayName(
        state.pendingItem?.summaryData.Name || latestDoctorName,
        fallbackLabel
      );
      return {
        statusTitle: `Reading ${targetName}...`,
        statusSub: 'Collecting specialty, contact, and credentials',
      };
    }
    const savedLabel = latestDoctorName
      ? formatDoctorDisplayName(latestDoctorName, '')
      : '';
    return {
      statusTitle: savedLabel ? `Saved ${savedLabel}` : `Scanning page ${currentPage}...`,
      statusSub: 'Looking through directory entries',
    };
  }, [
    currentPage,
    isLaunching,
    latestDoctorName,
    state.currentPageItemIndex,
    state.pendingItem?.summaryData.Name,
    state.phase,
    state.targetUiPageNumber,
  ]);

  const activeSelectorDisplay =
    matchedProfile?.itemSelector ||
    (summary?.containerType && summary.containerType !== 'none'
      ? `auto:${summary.containerType}`
      : 'auto-detect');

  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup id="medical-extractor-shell">
        <div className="extension-shell min-h-screen w-full flex flex-col p-page-margin relative overflow-x-hidden">
          <div className={bugReportOpen ? 'hidden' : 'flex-1 flex flex-col'}>
            {activeView === 'settings' && (
              <SettingsView
                config={config}
                debugMode={debugMode}
                siteProfileLabel={siteProfileDisplay}
                hasMatchedProfile={Boolean(matchedProfile)}
                profiles={profiles}
                currentHostname={hostname}
                onBack={() =>
                  setViewOverride(settingsReturnView === 'extracting' ? null : settingsReturnView)
                }
                onSave={(nextConfig, nextDebug) => void handleSaveSettings(nextConfig, nextDebug)}
                onSaveProfile={(profile) =>
                  void browser.runtime.sendMessage({ type: 'SAVE_PROFILE', profile })
                }
                onDeleteProfile={(profileId) =>
                  void browser.runtime.sendMessage({ type: 'DELETE_PROFILE', profileId })
                }
                onImportProfiles={(imported) =>
                  void browser.runtime.sendMessage({ type: 'IMPORT_PROFILES', profiles: imported })
                }
                onOpenBugReport={() => void openBugReport()}
              />
            )}

            {activeView === 'extracting' && (
              <ExtractingView
                siteProfile={siteProfileDisplay}
                jobPhase={state.phase}
                pauseReason={state.pauseReason}
                debugMode={debugMode}
                onToggleDebug={handleToggleDebug}
                activeWaves={activeWaves}
                pendingSlot={pendingSlot}
                currentWaveIndex={currentWaveIndex}
                totalWavesOnPage={totalWavesOnPage}
                pageCompletedCount={pageCompletedCount}
                pageTotalCount={pageTotalCount}
                isLaunching={isLaunching}
                totalSaved={records.length}
                currentPage={currentPage}
                targetPages={effectiveTargetPages}
                userCap={userCap}
                isIndeterminate={isIndeterminate}
                progressPercent={progressPercent}
                statusTitle={statusTitle}
                statusSub={statusSub}
                statusMessage={state.statusMessage}
                warningsCount={state.stats.warningsCount}
                skippedCount={skipped.length}
                minDelayMs={config.minDelayMs}
                maxDelayMs={config.maxDelayMs}
                activeSelector={activeSelectorDisplay}
                onPause={() => void browser.runtime.sendMessage({ type: 'PAUSE_JOB' })}
                onResume={() => void browser.runtime.sendMessage({ type: 'RESUME_JOB' })}
                onStop={() => void browser.runtime.sendMessage({ type: 'STOP_JOB' })}
                onOpenSettings={() => openSettingsFrom('extracting')}
                onOpenBugReport={() => void openBugReport()}
              />
            )}

            {activeView === 'completed' && (
              <CompletedView
                siteProfile={siteProfileDisplay}
                jobPhase={state.phase}
                records={records}
                skipped={skipped}
                pagesScanned={Math.max(1, state.currentPage)}
                warningsCount={state.stats.warningsCount}
                onExportCsv={handleExportCsv}
                onAddMore={() => setViewOverride('setup')}
                onClear={() => void handleClearSession()}
                onOpenBugReport={() => void openBugReport()}
              />
            )}

            {activeView === 'setup' && (
              <SetupView
                siteProfile={siteProfileDisplay}
                hostname={hostname}
                summary={summary}
                scanning={scanning}
                isHighlighted={highlightEnabled}
                disabled={!tabInfo}
                permissionWarning={permissionWarning}
                config={config}
                matchedProfile={matchedProfile}
                existingSavedCount={records.length}
                onOpenSettings={() => openSettingsFrom('setup')}
                onScan={() => tabInfo && void scanTab(tabInfo.id)}
                onToggleHighlight={() => void handleToggleHighlight()}
                onStartPicker={(mode) => void handleStartPicker(mode)}
                onConfigChange={(c) => void handleConfigChange(c)}
                onRequestHostAccess={() => void handleRequestHostAccess()}
                onStart={() => void handleStart()}
                onViewCompleted={records.length > 0 ? () => setViewOverride('completed') : undefined}
                onOpenBugReport={() => void openBugReport()}
              />
            )}
          </div>

          {bugReportOpen && (
            <BugReportView
              initialUrl={bugReportInitialUrl}
              recentErrors={bugReportErrors}
              onBack={() => setBugReportOpen(false)}
            />
          )}
        </div>
      </LayoutGroup>
    </MotionConfig>
  );
}
