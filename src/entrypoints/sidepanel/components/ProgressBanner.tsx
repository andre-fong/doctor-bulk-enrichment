import React from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import { isRunningPhase, type JobState } from '../../../lib/types/job';

interface Props {
  state: JobState;
  onResume: () => void;
}

export const ProgressBanner: React.FC<Props> = ({ state, onResume }) => {
  const maxAllowed = state.config.allPages ? state.config.allPagesCap : state.config.maxPages;
  const isBlocked = state.phase === 'PAUSED_BLOCKED';
  const isCompleted = state.phase === 'COMPLETED';
  const running = isRunningPhase(state.phase);

  return (
    <section className="space-y-2">
      {isBlocked && state.pauseReason && (
        <div
          data-testid="blocked-banner"
          className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950 shadow-sm"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <div className="font-semibold">Action Required — Extraction Paused</div>
              <p className="mt-0.5 text-[11px] text-amber-900">{state.pauseReason.message}</p>
              <button
                type="button"
                data-testid="blocked-resume-btn"
                onClick={onResume}
                className="mt-2 rounded bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
              >
                I Solved It — Resume
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800" data-testid="job-phase">
            {isCompleted ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            ) : state.phase === 'PAUSED_USER' ? (
              <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
            ) : (
              <Info className={`h-3.5 w-3.5 ${running ? 'text-brand-600 animate-pulse' : 'text-slate-400'}`} />
            )}
            <span>{state.phase}</span>
          </span>
          <span className="text-slate-500 font-medium" data-testid="page-progress">
            Page {state.currentPage} / {maxAllowed}
          </span>
        </div>

        <p className="mt-1 text-[11px] text-slate-600 truncate" title={state.statusMessage} data-testid="status-message">
          {state.statusMessage}
        </p>

        <div className="mt-2 grid grid-cols-4 gap-1.5 text-center">
          <div className="rounded bg-slate-50 p-1.5 border border-slate-100">
            <div className="text-[10px] text-slate-500">Item</div>
            <div className="text-xs font-bold text-slate-800" data-testid="stat-item">
              {state.currentPageItemIndex}/{state.currentPageItemCount}
            </div>
          </div>
          <div className="rounded bg-brand-50 p-1.5 border border-brand-100">
            <div className="text-[10px] text-brand-700">Extracted</div>
            <div className="text-xs font-bold text-brand-800" data-testid="stat-extracted">
              {state.stats.extracted}
            </div>
          </div>
          <div className="rounded bg-amber-50 p-1.5 border border-amber-100">
            <div className="text-[10px] text-amber-700">Warnings</div>
            <div className="text-xs font-bold text-amber-800" data-testid="stat-warnings">
              {state.stats.warningsCount}
            </div>
          </div>
          <div className="rounded bg-rose-50 p-1.5 border border-rose-100">
            <div className="text-[10px] text-rose-700">Skipped</div>
            <div className="text-xs font-bold text-rose-800" data-testid="stat-skipped">
              {state.stats.skippedOrErrors}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
