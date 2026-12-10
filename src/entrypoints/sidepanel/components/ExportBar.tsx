import React, { useState } from 'react';
import { Download, Trash2 } from 'lucide-react';

interface Props {
  recordCount: number;
  isRunning: boolean;
  onExportCsv: () => void;
  onClearSession: () => void;
}

export const ExportBar: React.FC<Props> = ({
  recordCount,
  isRunning,
  onExportCsv,
  onClearSession,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <footer className="sticky bottom-0 border-t border-slate-200 bg-white px-3 py-2.5 flex items-center gap-2">
      <button
        type="button"
        data-testid="export-csv-btn"
        disabled={recordCount === 0}
        onClick={onExportCsv}
        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
      >
        <Download className="h-3.5 w-3.5" />
        Export CSV ({recordCount})
      </button>

      {!confirmClear ? (
        <button
          type="button"
          data-testid="clear-session-btn"
          disabled={isRunning}
          onClick={() => setConfirmClear(true)}
          title="Clear extracted records and reset session"
          className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Clear
        </button>
      ) : (
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="confirm-clear-btn"
            onClick={() => {
              setConfirmClear(false);
              onClearSession();
            }}
            className="rounded-md bg-rose-600 px-2 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
          >
            Confirm
          </button>
          <button
            type="button"
            onClick={() => setConfirmClear(false)}
            className="rounded-md border border-slate-200 px-2 py-1.5 text-xs text-slate-600"
          >
            No
          </button>
        </div>
      )}
    </footer>
  );
};
