import React from 'react';
import { Crosshair, Eye, EyeOff, RefreshCw, Sparkles } from 'lucide-react';
import type { PageDetectionSummary } from '../../../lib/types/job';
import type { PickerMode } from '../../../lib/types/messages';

interface Props {
  summary: PageDetectionSummary | null;
  scanning: boolean;
  highlightEnabled: boolean;
  disabled: boolean;
  onScan: () => void;
  onToggleHighlight: () => void;
  onStartPicker: (mode: PickerMode) => void;
}

const CONTAINER_LABELS: Record<PageDetectionSummary['containerType'], string> = {
  table: '<table>',
  list: '<ul>/<ol>',
  dl: '<dl>',
  cards: '<cards>',
  aria: 'ARIA grid/list',
  profile: 'Site Profile',
  none: 'none',
};

export const DetectionCard: React.FC<Props> = ({
  summary,
  scanning,
  highlightEnabled,
  disabled,
  onScan,
  onToggleHighlight,
  onStartPicker,
}) => {
  const itemCount = summary?.itemCount ?? 0;
  const containerLabel = summary ? CONTAINER_LABELS[summary.containerType] : 'scanning...';

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Sparkles className="h-3.5 w-3.5 text-brand-600 shrink-0" />
            <span>Page Detection</span>
            {summary?.matchedProfileName && (
              <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-700 border border-brand-200 truncate">
                {summary.matchedProfileName}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-600" data-testid="detection-badge">
            {summary === null ? (
              'Scanning active tab...'
            ) : itemCount > 0 ? (
              <>
                Detected <strong className="text-slate-900">{itemCount}</strong> results in{' '}
                <code className="rounded bg-slate-100 px-1 text-[11px]">{containerLabel}</code>
                {summary.hasNext ? ` + ${summary.nextLabel || 'Next'}` : ' (no Next control)'}
              </>
            ) : (
              'No repeating results list detected on this page.'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onScan}
          disabled={scanning || disabled}
          title="Re-scan current tab"
          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${scanning ? 'animate-spin' : ''}`} />
          Scan
        </button>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={onToggleHighlight}
          disabled={disabled || itemCount === 0}
          data-testid="toggle-highlight-btn"
          className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium border transition ${
            highlightEnabled
              ? 'border-brand-600 bg-brand-600 text-white'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          } disabled:opacity-45`}
        >
          {highlightEnabled ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
          {highlightEnabled ? 'Hide Highlights' : 'Highlight Detected'}
        </button>

        <button
          type="button"
          onClick={() => onStartPicker('list')}
          disabled={disabled}
          data-testid="pick-list-btn"
          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45"
        >
          <Crosshair className="h-3 w-3 text-brand-600" />
          Teach / Pick List
        </button>

        <button
          type="button"
          onClick={() => onStartPicker('detail')}
          disabled={disabled}
          data-testid="pick-detail-btn"
          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45"
        >
          <Crosshair className="h-3 w-3 text-slate-500" />
          Pick Detail Fields
        </button>
      </div>
    </section>
  );
};
