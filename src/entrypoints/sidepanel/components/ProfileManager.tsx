import React, { useRef, useState } from 'react';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import type { DetailMode, SiteProfile } from '../../../lib/types/profile';

interface Props {
  profiles: SiteProfile[];
  currentHostname: string;
  onSaveProfile: (profile: SiteProfile) => void;
  onDeleteProfile: (profileId: string) => void;
  onImportProfiles: (profiles: SiteProfile[]) => void;
}

export const ProfileManager: React.FC<Props> = ({
  profiles,
  currentHostname,
  onSaveProfile,
  onDeleteProfile,
  onImportProfiles,
}) => {
  const [editing, setEditing] = useState<SiteProfile | null>(null);
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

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
      detailMode: 'auto',
      detailRootSelector: '',
      fieldOverrides: {},
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={handleNewBlank}
          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
        >
          <Plus className="h-3 w-3" />
          New Profile
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="import-profiles-btn"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3 w-3" />
            Import JSON
          </button>
          <button
            type="button"
            data-testid="export-profiles-btn"
            disabled={profiles.length === 0}
            onClick={handleExportJson}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45"
          >
            <Download className="h-3 w-3" />
            Export JSON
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

      {importError && (
        <div className="rounded bg-rose-50 border border-rose-200 p-2 text-[11px] text-rose-700">
          {importError}
        </div>
      )}

      {editing && (
        <div className="rounded-lg border border-brand-300 bg-brand-50/40 p-2.5 space-y-2 text-[11px]">
          <div className="font-semibold text-slate-800">Edit Site Profile</div>
          <div className="grid grid-cols-2 gap-1.5">
            <input
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              placeholder="Profile Name"
              className="rounded border border-slate-300 bg-white px-2 py-1"
            />
            <input
              value={editing.hostname}
              onChange={(e) => setEditing({ ...editing, hostname: e.target.value })}
              placeholder="Hostname (e.g. *.cpsa.ca)"
              className="rounded border border-slate-300 bg-white px-2 py-1"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <input
              value={editing.pathPattern}
              onChange={(e) => setEditing({ ...editing, pathPattern: e.target.value })}
              placeholder="Path glob (*)"
              className="rounded border border-slate-300 bg-white px-2 py-1"
            />
            <select
              value={editing.detailMode}
              onChange={(e) => setEditing({ ...editing, detailMode: e.target.value as DetailMode })}
              className="rounded border border-slate-300 bg-white px-2 py-1"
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
            className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[10px]"
          />
          <input
            value={editing.triggerSelector ?? ''}
            onChange={(e) => setEditing({ ...editing, triggerSelector: e.target.value })}
            placeholder="Trigger Selector inside item (optional)"
            className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[10px]"
          />
          <input
            value={editing.nextSelector ?? ''}
            onChange={(e) => setEditing({ ...editing, nextSelector: e.target.value })}
            placeholder="Next Page Selector (optional)"
            className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[10px]"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onSaveProfile(editing);
                setEditing(null);
              }}
              className="rounded bg-brand-600 px-2.5 py-1 font-semibold text-white"
            >
              Save
            </button>
          </div>
        </div>
      )}

      {profiles.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-center text-xs text-slate-500">
          No Site Profiles saved. Use <strong>Teach / Pick List</strong> on unfamiliar directories.
        </div>
      ) : (
        <ul className="space-y-1.5" data-testid="profiles-list">
          {profiles.map((p) => (
            <li
              key={p.id}
              className="rounded-lg border border-slate-200 bg-white p-2 text-[11px] shadow-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={p.enabled}
                    onChange={(e) => onSaveProfile({ ...p, enabled: e.target.checked })}
                    className="rounded border-slate-300 text-brand-600"
                  />
                  <span>{p.name}</span>
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setEditing(p)}
                    className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-700 hover:bg-slate-50"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteProfile(p.id)}
                    className="rounded border border-rose-200 p-1 text-rose-600 hover:bg-rose-50"
                    title="Delete profile"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
              <div className="mt-1 text-[10px] text-slate-500 font-mono truncate">
                {p.hostname}
                {p.pathPattern} | items: {p.itemSelector || '(detail overrides only)'}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
