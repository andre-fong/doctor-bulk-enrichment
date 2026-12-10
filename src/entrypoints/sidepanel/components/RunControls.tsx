import React from 'react';
import { Pause, Play, Square } from 'lucide-react';
import { isRunningPhase, type JobConfig, type JobPhase } from '../../../lib/types/job';

interface Props {
  config: JobConfig;
  phase: JobPhase;
  canStart: boolean;
  onConfigChange: (config: JobConfig) => void;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
}

export const RunControls: React.FC<Props> = ({
  config,
  phase,
  canStart,
  onConfigChange,
  onStart,
  onPause,
  onResume,
  onStop,
}) => {
  const running = isRunningPhase(phase);
  const paused = phase === 'PAUSED_USER' || phase === 'PAUSED_BLOCKED';

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm space-y-2.5">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[11px] font-medium text-slate-600" htmlFor="mde-max-pages">
            Max Pages
          </label>
          <div className="mt-1 flex items-center gap-1.5">
            <input
              id="mde-max-pages"
              data-testid="max-pages-input"
              type="number"
              min={1}
              max={999}
              disabled={running || config.allPages}
              value={config.allPages ? config.allPagesCap : config.maxPages}
              onChange={(e) => {
                const val = Math.max(1, Number(e.target.value) || 1);
                onConfigChange(
                  config.allPages
                    ? { ...config, allPagesCap: val }
                    : { ...config, maxPages: val }
                );
              }}
              className="w-full rounded border border-slate-300 px-2 py-1 text-xs text-slate-900 disabled:bg-slate-100"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600">
            Delay Range (ms)
          </label>
          <div className="mt-1 flex items-center gap-1">
            <input
              data-testid="min-delay-input"
              aria-label="Min delay milliseconds"
              type="number"
              min={0}
              max={30000}
              step={100}
              disabled={running}
              value={config.minDelayMs}
              onChange={(e) =>
                onConfigChange({
                  ...config,
                  minDelayMs: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-1/2 rounded border border-slate-300 px-1.5 py-1 text-xs text-slate-900 disabled:bg-slate-100"
            />
            <span className="text-[11px] text-slate-400">–</span>
            <input
              data-testid="max-delay-input"
              aria-label="Max delay milliseconds"
              type="number"
              min={0}
              max={60000}
              step={100}
              disabled={running}
              value={config.maxDelayMs}
              onChange={(e) =>
                onConfigChange({
                  ...config,
                  maxDelayMs: Math.max(config.minDelayMs, Number(e.target.value) || 0),
                })
              }
              className="w-1/2 rounded border border-slate-300 px-1.5 py-1 text-xs text-slate-900 disabled:bg-slate-100"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700">
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            data-testid="all-pages-checkbox"
            disabled={running}
            checked={config.allPages}
            onChange={(e) => onConfigChange({ ...config, allPages: e.target.checked })}
            className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
          />
          <span>All pages (cap {config.allPagesCap})</span>
        </label>

        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            data-testid="include-metadata-checkbox"
            checked={config.includeMetadata}
            onChange={(e) => onConfigChange({ ...config, includeMetadata: e.target.checked })}
            className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
          />
          <span>Include metadata columns</span>
        </label>
      </div>

      <div className="flex items-center gap-2 pt-0.5">
        {!running && !paused && (
          <button
            type="button"
            data-testid="start-btn"
            disabled={!canStart}
            onClick={onStart}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-brand-700 disabled:opacity-45"
          >
            <Play className="h-3.5 w-3.5" />
            Start Extraction
          </button>
        )}

        {running && (
          <button
            type="button"
            data-testid="pause-btn"
            onClick={onPause}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-amber-600"
          >
            <Pause className="h-3.5 w-3.5" />
            Pause
          </button>
        )}

        {paused && (
          <button
            type="button"
            data-testid="resume-btn"
            onClick={onResume}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-brand-700"
          >
            <Play className="h-3.5 w-3.5" />
            Resume
          </button>
        )}

        {(running || paused) && (
          <button
            type="button"
            data-testid="stop-btn"
            onClick={onStop}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
          >
            <Square className="h-3.5 w-3.5" />
            Stop
          </button>
        )}
      </div>
    </section>
  );
};
