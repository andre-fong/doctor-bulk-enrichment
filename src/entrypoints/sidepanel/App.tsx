import React, { useCallback, useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { Stethoscope } from 'lucide-react';
import { serializeRecordsToCsv } from '../../lib/export/csv';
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
import { DetectionCard } from './components/DetectionCard';
import { ExportBar } from './components/ExportBar';
import { PreviewTable } from './components/PreviewTable';
import { ProfileManager } from './components/ProfileManager';
import { ProgressBanner } from './components/ProgressBanner';
import { RunControls } from './components/RunControls';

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
  const [activeTabView, setActiveTabView] = useState<'records' | 'profiles'>('records');
  const [permissionWarning, setPermissionWarning] = useState(false);

  const tabInfoRef = useRef(tabInfo);
  const phaseRef = useRef(state.phase);
  useEffect(() => {
    tabInfoRef.current = tabInfo;
  }, [tabInfo]);
  useEffect(() => {
    phaseRef.current = state.phase;
  }, [state.phase]);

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
      setConfig(jobState.config);
    }
    if (Array.isArray(recs)) setRecords(recs);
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
        setState(msg.state);
        setConfig(msg.state.config);
      } else if (msg.type === 'RECORDS_UPDATED') {
        setRecords(msg.records);
        setSkipped(msg.skipped);
      } else if (msg.type === 'DETECTION_UPDATED') {
        setSummary(msg.summary);
      } else if (msg.type === 'PROFILES_UPDATED') {
        setProfiles(msg.profiles);
        const curTab = tabInfoRef.current;
        if (curTab && !isRunningPhase(phaseRef.current)) {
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
        if (resolved && !isRunningPhase(phaseRef.current)) {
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
  }, [refreshAll, scanTab]);

  const handleConfigChange = async (nextConfig: JobConfig) => {
    setConfig(nextConfig);
    await browser.runtime.sendMessage({ type: 'UPDATE_CONFIG', config: nextConfig });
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
    setHighlightEnabled(false);
    await browser.runtime.sendMessage({
      type: 'TOGGLE_HIGHLIGHT',
      tabId: resolved.id,
      enabled: false,
    }).catch(() => {});
    await browser.runtime.sendMessage({
      type: 'START_JOB',
      tabId: resolved.id,
      config,
    });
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

  const running = isRunningPhase(state.phase);
  let hostname = '';
  try {
    hostname = tabInfo?.url ? new URL(tabInfo.url).hostname : '';
  } catch {
    hostname = '';
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white px-3 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-7 w-7 rounded-md bg-brand-600 text-white flex items-center justify-center shrink-0">
            <Stethoscope className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xs font-bold text-slate-900 truncate">
              Medical Directory Extractor
            </h1>
            <p className="text-[10px] text-slate-500 truncate" data-testid="active-host">
              {hostname || 'No active web page'}
            </p>
          </div>
        </div>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
          Proposal 1A
        </span>
      </header>

      <main className="flex-1 p-3 space-y-2.5 overflow-y-auto">
        {permissionWarning && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900">
            <div>Unable to inspect the active tab. On Firefox MV3, ensure site access is granted or reload the page.</div>
            <button
              type="button"
              onClick={handleRequestHostAccess}
              className="mt-1.5 rounded bg-amber-600 px-2 py-1 text-[11px] font-semibold text-white"
            >
              Grant Site Access
            </button>
          </div>
        )}

        <DetectionCard
          summary={summary}
          scanning={scanning}
          highlightEnabled={highlightEnabled}
          disabled={running || !tabInfo}
          onScan={() => tabInfo && void scanTab(tabInfo.id)}
          onToggleHighlight={() => void handleToggleHighlight()}
          onStartPicker={(mode) => void handleStartPicker(mode)}
        />

        <RunControls
          config={config}
          phase={state.phase}
          canStart={Boolean(tabInfo) && (summary?.itemCount ?? 0) > 0}
          onConfigChange={(c) => void handleConfigChange(c)}
          onStart={() => void handleStart()}
          onPause={() => void browser.runtime.sendMessage({ type: 'PAUSE_JOB' })}
          onResume={() => void browser.runtime.sendMessage({ type: 'RESUME_JOB' })}
          onStop={() => void browser.runtime.sendMessage({ type: 'STOP_JOB' })}
        />

        <ProgressBanner
          state={state}
          onResume={() => void browser.runtime.sendMessage({ type: 'RESUME_JOB' })}
        />

        <div className="flex border-b border-slate-200 text-xs font-medium">
          <button
            type="button"
            data-testid="tab-records"
            onClick={() => setActiveTabView('records')}
            className={`px-3 py-1.5 border-b-2 transition ${
              activeTabView === 'records'
                ? 'border-brand-600 text-brand-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Extracted ({records.length})
          </button>
          <button
            type="button"
            data-testid="tab-profiles"
            onClick={() => setActiveTabView('profiles')}
            className={`px-3 py-1.5 border-b-2 transition ${
              activeTabView === 'profiles'
                ? 'border-brand-600 text-brand-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Site Profiles ({profiles.length})
          </button>
        </div>

        {activeTabView === 'records' ? (
          <PreviewTable records={records} skipped={skipped} />
        ) : (
          <ProfileManager
            profiles={profiles}
            currentHostname={hostname}
            onSaveProfile={(profile) =>
              void browser.runtime.sendMessage({ type: 'SAVE_PROFILE', profile })
            }
            onDeleteProfile={(profileId) =>
              void browser.runtime.sendMessage({ type: 'DELETE_PROFILE', profileId })
            }
            onImportProfiles={(imported) =>
              void browser.runtime.sendMessage({ type: 'IMPORT_PROFILES', profiles: imported })
            }
          />
        )}
      </main>

      <ExportBar
        recordCount={records.length}
        isRunning={running}
        onExportCsv={handleExportCsv}
        onClearSession={() => void browser.runtime.sendMessage({ type: 'CLEAR_SESSION' })}
      />
    </div>
  );
}
