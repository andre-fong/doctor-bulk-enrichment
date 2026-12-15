import React, { useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Download, Flag, Plus, Terminal, Trash2, Upload } from 'lucide-react';
import { motion } from 'motion/react';
import type { JobConfig } from '../../../lib/types/job';
import type { DetailMode, SiteProfile } from '../../../lib/types/profile';

interface SettingsViewProps {
  config: JobConfig;
  debugMode: boolean;
  siteProfileLabel: string;
  hasMatchedProfile: boolean;
  profiles: SiteProfile[];
  currentHostname: string;
  onBack: () => void;
  onSave: (nextConfig: JobConfig, nextDebugMode: boolean) => void;
  onSaveProfile: (profile: SiteProfile) => void;
  onDeleteProfile: (profileId: string) => void;
  onImportProfiles: (profiles: SiteProfile[]) => void;
  onOpenBugReport: () => void;
}

export function SettingsView({
  config,
  debugMode: initialDebugMode,
  siteProfileLabel,
  hasMatchedProfile,
  profiles,
  currentHostname,
  onBack,
  onSave,
  onSaveProfile,
  onDeleteProfile,
  onImportProfiles,
  onOpenBugReport,
}: SettingsViewProps) {
  const [minDelayMs, setMinDelayMs] = useState(config.minDelayMs);
  const [maxDelayMs, setMaxDelayMs] = useState(config.maxDelayMs);
  const [includeMetadata, setIncludeMetadata] = useState(config.includeMetadata);
  const [debugMode, setDebugMode] = useState(initialDebugMode);

  const [editing, setEditing] = useState<SiteProfile | null>(null);
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSave = () => {
    const safeMin = Math.max(0, minDelayMs);
    const safeMax = Math.max(safeMin, maxDelayMs);
    onSave(
      {
        ...config,
        minDelayMs: safeMin,
        maxDelayMs: safeMax,
        includeMetadata,
      },
      debugMode
    );
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(profiles, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'site-profiles.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError('');
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) {
        throw new Error('Expected a JSON array of SiteProfile objects.');
      }
      onImportProfiles(parsed as SiteProfile[]);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Invalid JSON file');
    } finally {
      e.target.value = '';
    }
  };

  const handleNewBlank = () => {
    setEditing({
      id: `prof_${Date.now()}`,
      name: `${currentHostname || 'custom'} Profile`,
      enabled: true,
      hostname: currentHostname || 'example.com',
      pathPattern: '*',
      itemSelector: '',
      triggerSelector: '',
      nextSelector: '',
      totalPagesSelector: '',
      detailMode: 'auto',
      detailRootSelector: '',
      fieldOverrides: {},
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: 18 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
      className="flex-1 flex flex-col justify-between gap-gutter-lg"
    >
      {/* Contextual Settings Header */}
      <header className="flex items-center gap-gutter-md">
        <button
          type="button"
          data-testid="settings-back-btn"
          onClick={onBack}
          aria-label="Back to setup"
          className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface-variant hover:border-light-primary/60 hover:text-light-primary transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-[18px] h-[18px]" aria-hidden="true" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="font-headline text-title-lg text-light-on-surface leading-tight">
            Settings
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Timing, site profiles, export &amp; developer options
          </p>
        </div>
      </header>

      {/* Main Settings Content */}
      <main className="flex-1 flex flex-col gap-gutter-lg">
        {/* Extraction Timing & Site Profile */}
        <section aria-label="Extraction configuration" className="flex flex-col gap-gutter-sm">
          <h2 className="font-label text-label-md text-light-on-surface-variant px-gutter-xs">
            Extraction config
          </h2>

          <article className="rounded-lg bg-light-surface-container-lowest/95 border border-light-outline-variant/80 p-gutter-lg flex flex-col gap-gutter-md shadow-[0_6px_20px_-10px_rgba(7,100,83,0.12)]">
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface">
                Delay range (ms)
              </span>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Random pause between opening each doctor profile
              </p>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-gutter-sm mt-gutter-xs">
                <input
                  type="number"
                  data-testid="min-delay-input"
                  min={0}
                  max={30000}
                  step={100}
                  value={minDelayMs}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!Number.isNaN(val)) setMinDelayMs(Math.max(0, val));
                  }}
                  aria-label="Minimum delay in milliseconds"
                  className="w-full rounded-md border border-light-outline-variant bg-light-surface-container-low px-gutter-md py-gutter-sm font-mono text-mono-sm text-light-on-surface tabular-nums text-center focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
                />
                <span className="font-body text-body-md text-light-on-surface-variant">–</span>
                <input
                  type="number"
                  data-testid="max-delay-input"
                  min={0}
                  max={60000}
                  step={100}
                  value={maxDelayMs}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!Number.isNaN(val)) setMaxDelayMs(Math.max(0, val));
                  }}
                  aria-label="Maximum delay in milliseconds"
                  className="w-full rounded-md border border-light-outline-variant bg-light-surface-container-low px-gutter-md py-gutter-sm font-mono text-mono-sm text-light-on-surface tabular-nums text-center focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
                />
              </div>
            </div>

            <div className="border-t border-light-outline-variant/60 pt-gutter-md flex items-center justify-between gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs min-w-0">
                <span className="font-label text-label-md text-light-on-surface">
                  Active site profile
                </span>
                <span className="font-mono text-mono-sm text-light-on-surface-variant truncate">
                  {siteProfileLabel}
                </span>
              </div>
              <span
                role="status"
                className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full shrink-0 ${
                  hasMatchedProfile
                    ? 'bg-light-secondary-container text-light-on-secondary-container'
                    : 'bg-accent-blue-soft text-accent-blue-ink'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    hasMatchedProfile ? 'bg-light-primary' : 'bg-accent-blue'
                  }`}
                  aria-hidden="true"
                />
                <span className="font-label text-label-md">
                  {hasMatchedProfile ? 'Matched' : 'Auto'}
                </span>
              </span>
            </div>
          </article>
        </section>

        {/* Export & Developer Options */}
        <section aria-label="Export and developer options" className="flex flex-col gap-gutter-sm">
          <h2 className="font-label text-label-md text-light-on-surface-variant px-gutter-xs">
            Export &amp; developer
          </h2>

          <article className="rounded-lg bg-light-surface-container-lowest/95 border border-light-outline-variant/80 p-gutter-lg flex flex-col gap-gutter-md shadow-[0_6px_20px_-10px_rgba(7,100,83,0.12)]">
            <label className="flex items-start gap-gutter-md cursor-pointer select-none">
              <input
                type="checkbox"
                data-testid="include-metadata-checkbox"
                checked={includeMetadata}
                onChange={(e) => setIncludeMetadata(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded-sm border-light-outline text-light-primary focus:ring-light-primary shrink-0 accent-[#076453]"
              />
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-title text-title-md text-light-on-surface">
                  Include metadata columns
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant text-pretty">
                  Append profile URL, source URL, timestamp, and unmapped JSON to CSV
                </span>
              </div>
            </label>

            <div className="border-t border-light-outline-variant/60 pt-gutter-md">
              <label className="flex items-start gap-gutter-md cursor-pointer select-none">
                <input
                  id="debug-mode-toggle"
                  data-testid="debug-mode-checkbox"
                  type="checkbox"
                  checked={debugMode}
                  onChange={(e) => setDebugMode(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded-sm border-light-outline text-accent-blue focus:ring-accent-blue shrink-0 accent-[#1D6FE2]"
                />
                <div className="flex flex-col gap-gutter-xs">
                  <span className="font-title text-title-md text-light-on-surface">Debug Mode</span>
                  <span className="font-body text-body-sm text-light-on-surface-variant text-pretty">
                    Show live phase, selectors, item index, timing logs, and zero-count badges while
                    running
                  </span>
                </div>
              </label>
            </div>
          </article>
        </section>

        {/* Live Debug Preview Hint */}
        {debugMode && (
          <section
            id="debug-preview-note"
            className="rounded-lg bg-accent-blue-soft/75 border border-accent-blue/35 p-gutter-md flex items-start gap-gutter-sm"
          >
            <Terminal className="w-[18px] h-[18px] text-accent-blue shrink-0 mt-0.5" aria-hidden="true" />
            <p className="font-body text-body-sm text-accent-blue-ink text-pretty">
              When Debug Mode is on, a developer log drawer appears during extraction with item
              counters, selector hits, and request delays.
            </p>
          </section>
        )}

        {/* Saved Site Profiles Management */}
        <section aria-label="Site profiles" className="flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm px-gutter-xs">
            <h2 className="font-label text-label-md text-light-on-surface-variant">
              Site Profiles ({profiles.length})
            </h2>
            <div className="flex items-center gap-gutter-xs">
              <button
                type="button"
                onClick={handleNewBlank}
                className="inline-flex items-center gap-1 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-label text-label-sm text-light-on-surface hover:border-light-primary/60 cursor-pointer"
              >
                <Plus className="w-[12px] h-[12px]" aria-hidden="true" />
                <span>New</span>
              </button>
              <button
                type="button"
                data-testid="import-profiles-btn"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-label text-label-sm text-light-on-surface hover:border-accent-blue/60 cursor-pointer"
              >
                <Upload className="w-[12px] h-[12px]" aria-hidden="true" />
                <span>Import</span>
              </button>
              <button
                type="button"
                data-testid="export-profiles-btn"
                disabled={profiles.length === 0}
                onClick={handleExportJson}
                className="inline-flex items-center gap-1 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-label text-label-sm text-light-on-surface hover:border-accent-blue/60 disabled:opacity-45 cursor-pointer"
              >
                <Download className="w-[12px] h-[12px]" aria-hidden="true" />
                <span>Export</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleImportFile}
              />
            </div>
          </div>

          <article className="rounded-lg bg-light-surface-container-lowest/95 border border-light-outline-variant/80 p-gutter-md flex flex-col gap-gutter-sm shadow-[0_6px_20px_-10px_rgba(7,100,83,0.12)]">
            {importError && (
              <div className="rounded-sm bg-light-error-container border border-light-error/30 p-gutter-sm font-body text-body-sm text-light-on-error-container">
                {importError}
              </div>
            )}

            {editing && (
              <div className="rounded-md border border-light-primary/40 bg-light-surface-container-low p-gutter-md flex flex-col gap-gutter-sm">
                <div className="font-title text-title-md text-light-on-surface">
                  Edit Site Profile
                </div>
                <div className="grid grid-cols-2 gap-gutter-sm">
                  <input
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    placeholder="Profile Name"
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-body text-body-sm text-light-on-surface focus:border-light-primary focus:outline-none"
                  />
                  <input
                    value={editing.hostname}
                    onChange={(e) => setEditing({ ...editing, hostname: e.target.value })}
                    placeholder="Hostname (e.g. *.cpsa.ca)"
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-body text-body-sm text-light-on-surface focus:border-light-primary focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-gutter-sm">
                  <input
                    value={editing.pathPattern}
                    onChange={(e) => setEditing({ ...editing, pathPattern: e.target.value })}
                    placeholder="Path glob (*)"
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-body text-body-sm text-light-on-surface focus:border-light-primary focus:outline-none"
                  />
                  <select
                    value={editing.detailMode}
                    onChange={(e) =>
                      setEditing({ ...editing, detailMode: e.target.value as DetailMode })
                    }
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-body text-body-sm text-light-on-surface focus:border-light-primary focus:outline-none"
                  >
                    <option value="auto">Auto</option>
                    <option value="background-tab">Background Tab</option>
                    <option value="spawned-tab">JS-Spawned Tab</option>
                    <option value="spa-route">SPA Route</option>
                    <option value="modal">Modal / Accordion</option>
                    <option value="postback">Form Postback</option>
                  </select>
                </div>
                <input
                  value={editing.itemSelector}
                  onChange={(e) => setEditing({ ...editing, itemSelector: e.target.value })}
                  placeholder="Result Item CSS Selector"
                  className="w-full rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-mono text-[11px] text-light-on-surface focus:border-light-primary focus:outline-none"
                />
                <input
                  value={editing.triggerSelector ?? ''}
                  onChange={(e) => setEditing({ ...editing, triggerSelector: e.target.value })}
                  placeholder="Trigger Selector inside item (optional)"
                  className="w-full rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-mono text-[11px] text-light-on-surface focus:border-light-primary focus:outline-none"
                />
                <input
                  value={editing.nextSelector ?? ''}
                  onChange={(e) => setEditing({ ...editing, nextSelector: e.target.value })}
                  placeholder="Next Page Selector (optional)"
                  className="w-full rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-mono text-[11px] text-light-on-surface focus:border-light-primary focus:outline-none"
                />
                <input
                  data-testid="profile-total-pages-selector"
                  value={editing.totalPagesSelector ?? ''}
                  onChange={(e) =>
                    setEditing({ ...editing, totalPagesSelector: e.target.value || undefined })
                  }
                  placeholder="Total Pages Selector (optional, e.g. .pager-total)"
                  className="w-full rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1.5 font-mono text-[11px] text-light-on-surface focus:border-light-primary focus:outline-none"
                />
                <div className="flex justify-end gap-gutter-sm pt-1">
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-gutter-md py-1 font-label text-label-sm text-light-on-surface-variant cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSaveProfile(editing);
                      setEditing(null);
                    }}
                    className="rounded-sm bg-light-primary px-gutter-md py-1 font-label text-label-sm text-light-on-primary cursor-pointer"
                  >
                    Save Profile
                  </button>
                </div>
              </div>
            )}

            {profiles.length === 0 ? (
              <p className="font-body text-body-sm text-light-on-surface-variant text-center py-gutter-sm">
                No Site Profiles saved yet. Use <strong>Select Doctor List</strong> on unfamiliar
                directories.
              </p>
            ) : (
              <ul className="divide-y divide-light-outline-variant/50" data-testid="profiles-list">
                {profiles.map((p) => (
                  <li key={p.id} className="py-gutter-sm first:pt-0 last:pb-0 flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <label className="inline-flex items-center gap-gutter-sm font-title text-body-sm font-semibold text-light-on-surface cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={p.enabled}
                          onChange={(e) => onSaveProfile({ ...p, enabled: e.target.checked })}
                          className="w-3.5 h-3.5 rounded-sm border-light-outline text-light-primary accent-[#076453]"
                        />
                        <span className="truncate">{p.name}</span>
                      </label>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditing(p)}
                          className="rounded-sm border border-light-outline-variant px-2 py-0.5 font-label text-label-sm text-light-on-surface-variant hover:border-light-primary hover:text-light-primary cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteProfile(p.id)}
                          aria-label={`Delete ${p.name}`}
                          className="rounded-sm border border-light-error/30 p-1 text-light-error hover:bg-light-error-container cursor-pointer"
                          title="Delete profile"
                        >
                          <Trash2 className="w-[12px] h-[12px]" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <div className="font-mono text-[11px] text-light-outline truncate">
                      {p.hostname}
                      {p.pathPattern} · {p.itemSelector || '(detail overrides only)'}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </article>
        </section>

        {/* Support */}
        <section aria-label="Support" className="flex flex-col gap-gutter-sm">
          <h2 className="font-label text-label-md text-light-on-surface-variant px-gutter-xs">
            Support
          </h2>
          <button
            type="button"
            data-testid="report-bug-link"
            onClick={onOpenBugReport}
            className="group w-full text-left rounded-lg bg-light-surface-container-lowest/95 border border-light-outline-variant/80 p-gutter-md flex items-center gap-gutter-md hover:border-light-primary/60 hover:shadow-[0_6px_20px_-10px_rgba(7,100,83,0.16)] transition-all duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
          >
            <span
              className="w-9 h-9 rounded-md bg-light-surface-container-low text-light-primary flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <Flag className="w-[17px] h-[17px]" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="font-title text-title-md text-light-on-surface">Report a bug</p>
              <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                Send feedback or an issue to GitHub
              </p>
            </div>
            <ChevronRight
              className="w-[18px] h-[18px] text-light-on-surface-variant group-hover:text-light-primary group-hover:translate-x-0.5 transition-all shrink-0"
              aria-hidden="true"
            />
          </button>
        </section>
      </main>

      {/* Save Footer */}
      <footer className="pt-gutter-sm">
        <motion.button
          type="button"
          data-testid="save-settings-btn"
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.98 }}
          onClick={handleSave}
          className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded-full bg-gradient-to-r from-[#065A4B] via-[#076453] to-[#0B7763] text-light-on-primary font-label text-label-lg shadow-[0_10px_22px_-10px_rgba(7,100,83,0.48)] hover:from-[#076453] hover:to-[#118670] transition-all duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 cursor-pointer"
        >
          <Check className="w-[18px] h-[18px]" aria-hidden="true" />
          <span>Save Settings</span>
        </motion.button>
      </footer>
    </motion.div>
  );
}
