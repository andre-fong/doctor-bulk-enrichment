import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Plus,
  Table2,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { JobPhase } from '../../../lib/types/job';
import { CORE_FIELDS, type DoctorRecord, type SkippedItem } from '../../../lib/types/schema';
import { AppHeader } from './AppHeader';

interface CompletedViewProps {
  siteProfile: string;
  jobPhase: JobPhase;
  records: DoctorRecord[];
  skipped: SkippedItem[];
  pagesScanned: number;
  warningsCount: number;
  onExportCsv: () => void;
  onAddMore: () => void;
  onClear: () => void;
  onOpenBugReport: () => void;
}

export function CompletedView({
  siteProfile,
  jobPhase,
  records,
  skipped,
  pagesScanned,
  warningsCount,
  onExportCsv,
  onAddMore,
  onClear,
  onOpenBugReport,
}: CompletedViewProps) {
  const [downloaded, setDownloaded] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const isStopped = jobPhase === 'STOPPED';

  useEffect(() => {
    if (!confirmClear) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmClear(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmClear]);

  const handleExport = () => {
    onExportCsv();
    setDownloaded(true);
    window.setTimeout(() => setDownloaded(false), 2400);
  };

  if (showPreview) {
    return (
      <motion.div
        initial={{ opacity: 0, x: 18 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
        className="flex-1 flex flex-col justify-between gap-gutter-lg"
      >
        <span className="sr-only" data-testid="job-phase">
          {jobPhase}
        </span>

        <header className="flex items-center gap-gutter-md">
          <button
            type="button"
            onClick={() => setShowPreview(false)}
            aria-label="Back to completed summary"
            className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="font-headline text-title-lg text-light-on-surface leading-tight">
              Extracted Records ({records.length})
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant truncate">
              Click any doctor card to inspect all {CORE_FIELDS.length} fields across {pagesScanned}{' '}
              {pagesScanned === 1 ? 'page' : 'pages'}
            </p>
          </div>
        </header>

        <main
          data-testid="preview-list"
          className="flex-1 overflow-y-auto max-h-[520px] flex flex-col gap-gutter-sm pr-1"
        >
          {records.map((rec) => {
            const isOpen = expandedId === rec.id;
            const hasWarnings = rec.warnings.length > 0;
            return (
              <article
                key={rec.id}
                className="shrink-0 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden transition-colors"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : rec.id)}
                  className="w-full text-left p-gutter-md flex items-start gap-gutter-sm hover:bg-light-surface-container-low/60 cursor-pointer"
                >
                  <span className="mt-0.5 text-light-on-surface-variant shrink-0" aria-hidden="true">
                    {isOpen ? (
                      <ChevronDown className="w-[15px] h-[15px]" />
                    ) : (
                      <ChevronRight className="w-[15px] h-[15px]" />
                    )}
                  </span>
                  <div className="flex-1 min-w-0 flex flex-col gap-gutter-xs">
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <span className="font-title text-title-md text-light-on-surface truncate">
                        {rec.core.Name}
                      </span>
                      {hasWarnings && (
                        <span
                          title={`Missing fields: ${rec.warnings.join(', ')}`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm shrink-0"
                        >
                          <AlertTriangle className="w-[12px] h-[12px]" aria-hidden="true" />
                          <span>{rec.warnings.length}</span>
                        </span>
                      )}
                    </div>
                    <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                      {rec.core.Specialty || 'Specialty not listed'}
                      {rec.core['Sub-specialty'] ? ` · ${rec.core['Sub-specialty']}` : ''}
                    </p>
                    <p className="font-body text-body-sm text-light-outline truncate">
                      {rec.core.Location || rec.core.Email || rec.core['Phone number'] || '—'}
                    </p>
                  </div>
                </button>

                {isOpen && (
                  <div className="border-t border-light-outline-variant/60 bg-light-surface-container-low/55 p-gutter-md flex flex-col gap-gutter-sm">
                    {hasWarnings && (
                      <div className="rounded-sm bg-warning-container border border-warning/30 px-gutter-sm py-1.5 font-body text-body-sm text-on-warning-container">
                        Missing recommended field(s): {rec.warnings.join(', ')}
                      </div>
                    )}
                    <dl className="flex flex-col gap-1.5">
                      {CORE_FIELDS.map((field) => (
                        <div
                          key={field}
                          className="flex justify-between gap-gutter-md border-b border-light-outline-variant/40 pb-1 text-body-sm"
                        >
                          <dt className="font-label text-label-sm text-light-on-surface-variant shrink-0">
                            {field}
                          </dt>
                          <dd className="font-body text-light-on-surface text-right break-words min-w-0">
                            {rec.core[field] || '—'}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {Object.keys(rec.unmappedFields).length > 0 && (
                      <div className="pt-1">
                        <div className="font-label text-label-sm text-light-on-surface-variant">
                          Unmapped Fields
                        </div>
                        <pre className="mt-1 rounded-sm bg-light-surface-container p-gutter-sm font-mono text-[11px] overflow-x-auto text-light-on-surface">
                          {JSON.stringify(rec.unmappedFields, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}

          {skipped.length > 0 && (
            <details className="shrink-0 rounded-lg border border-light-error/30 bg-light-error-container/35 p-gutter-md text-body-sm">
              <summary className="cursor-pointer font-label text-label-md text-light-on-error-container">
                Skipped / Errors ({skipped.length})
              </summary>
              <ul className="mt-gutter-sm space-y-1.5 max-h-40 overflow-auto">
                {skipped.map((s) => (
                  <li
                    key={s.id}
                    className="rounded-sm bg-light-surface-container-lowest p-gutter-sm border border-light-error/20 text-light-on-surface"
                  >
                    <div className="font-label text-label-sm text-light-error">
                      Page {s.pageNumber}: {s.reason}
                    </div>
                    <div className="font-body text-[11px] text-light-on-surface-variant truncate mt-0.5">
                      {s.summarySnippet}
                    </div>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </main>

        <footer className="pt-gutter-sm">
          <button
            type="button"
            data-testid="export-csv-btn"
            disabled={records.length === 0}
            onClick={handleExport}
            className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded-full bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container active:scale-[0.98] disabled:opacity-50 transition-transform duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 cursor-pointer"
          >
            {downloaded ? (
              <Check className="w-[18px] h-[18px]" aria-hidden="true" />
            ) : (
              <Download className="w-[18px] h-[18px]" aria-hidden="true" />
            )}
            <span>{downloaded ? 'CSV Downloaded!' : `Export CSV (${records.length})`}</span>
          </button>
        </footer>
      </motion.div>
    );
  }

  return (
    <div className="flex-1 flex flex-col justify-between gap-gutter-lg">
      <span className="sr-only" data-testid="job-phase">
        {jobPhase}
      </span>

      <AppHeader siteProfile={siteProfile} rightAction="none" />

      {/* Top Celebration Stage: Elevated Blob + CSV / Spreadsheet Art */}
      <main className="flex-1 flex flex-col items-center justify-center gap-gutter-xl">
        <div
          className="relative w-full max-w-[300px] h-44 flex items-center justify-center"
          aria-hidden="true"
        >
          {/* Ambient glow */}
          <div className="blob-halo-outer absolute w-40 h-40 pointer-events-none" />

          {/* Left Floating Spreadsheet Card */}
          <motion.div
            initial={{ opacity: 0, x: 24, rotate: 0 }}
            animate={{ opacity: 1, x: 0, rotate: -7 }}
            transition={{ type: 'spring', stiffness: 220, damping: 20, delay: 0.12 }}
            className="float-slow absolute left-1 top-3 w-20 rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-xs shadow-sm"
          >
            <div className="grid grid-cols-3 gap-0.5">
              <div className="h-2 rounded-sm bg-light-secondary-container" />
              <div className="h-2 rounded-sm bg-accent-blue-soft" />
              <div className="h-2 rounded-sm bg-light-secondary-container" />
              <div className="h-2 rounded-sm bg-light-surface-container" />
              <div className="h-2 rounded-sm bg-light-surface-container" />
              <div className="h-2 rounded-sm bg-light-surface-container" />
              <div className="h-2 rounded-sm bg-light-surface-container" />
              <div className="h-2 rounded-sm bg-light-surface-container" />
              <div className="h-2 rounded-sm bg-light-surface-container" />
            </div>
          </motion.div>

          {/* Right Floating .CSV File Art with cerulean blue badge */}
          <motion.div
            initial={{ opacity: 0, x: -24, rotate: 0 }}
            animate={{ opacity: 1, x: 0, rotate: 7 }}
            transition={{ type: 'spring', stiffness: 220, damping: 20, delay: 0.18 }}
            className="float-slow-delayed absolute right-1 bottom-2 w-20 rounded-md bg-light-surface-container-lowest border border-accent-blue/35 p-gutter-sm shadow-sm flex flex-col items-center gap-gutter-xs"
          >
            <Table2 className="w-[20px] h-[20px] text-accent-blue" />
            <span className="px-gutter-xs py-0.5 rounded-sm bg-accent-blue-soft font-mono text-mono-sm text-accent-blue-ink">
              .CSV
            </span>
          </motion.div>

          {/* Elevated Central Green Blob with Checkmark (shared layoutId from extraction blob) */}
          <motion.div
            layoutId="extractor-core-blob"
            transition={{ type: 'spring', stiffness: 215, damping: 22 }}
            style={{ borderRadius: 9999 }}
            className="relative z-10 w-[104px] h-[104px] flex items-center justify-center"
          >
            <div className="blob-core absolute inset-0 text-light-on-primary-container flex items-center justify-center">
              <motion.span
                initial={{ scale: 0.4, rotate: -25, opacity: 0 }}
                animate={{ scale: 1, rotate: 0, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 300, damping: 18, delay: 0.12 }}
                className="inline-flex items-center justify-center"
              >
                <Check className="w-[44px] h-[44px]" strokeWidth={2.6} />
              </motion.span>
            </div>
          </motion.div>
        </div>

        {/* Completion Headline */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.12 }}
          className="text-center flex flex-col gap-gutter-xs"
        >
          <h2 className="font-headline text-headline-md text-light-on-surface">
            {isStopped ? 'Extraction Stopped' : 'Extraction Completed!'}
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            {records.length > 0
              ? 'Your doctor list is ready to download as a spreadsheet.'
              : 'No records were collected in this run.'}
          </p>
        </motion.div>

        {/* Clean Summary Stats Card */}
        <motion.article
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.18 }}
          className="w-full rounded-lg bg-light-surface-container-lowest/95 border border-light-outline-variant/80 p-gutter-lg flex flex-col gap-gutter-md shadow-[0_6px_20px_-10px_rgba(7,100,83,0.12)]"
        >
          <div className="grid grid-cols-2 gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-variant">
                Doctors saved
              </span>
              <span
                data-testid="stat-extracted"
                className="font-headline text-display-md-mobile text-light-primary tabular-nums"
              >
                {records.length}
              </span>
            </div>
            <div className="flex flex-col gap-gutter-xs border-l border-light-outline-variant/60 pl-gutter-md">
              <span className="font-label text-label-md text-light-on-surface-variant">
                Pages scanned
              </span>
              <span className="font-headline text-display-md-mobile text-accent-blue tabular-nums">
                {pagesScanned}
              </span>
            </div>
          </div>

          {(warningsCount > 0 || skipped.length > 0) && (
            <div className="flex items-center justify-center gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant/50">
              {warningsCount > 0 && (
                <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm tabular-nums">
                  {warningsCount} {warningsCount === 1 ? 'warning' : 'warnings'}
                </span>
              )}
              {skipped.length > 0 && (
                <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-light-error-container text-light-on-error-container font-label text-label-sm tabular-nums">
                  {skipped.length} skipped
                </span>
              )}
            </div>
          )}
        </motion.article>

        {(records.length > 0 || skipped.length > 0) && (
          <button
            type="button"
            data-testid="preview-records-btn"
            onClick={() => setShowPreview(true)}
            className="font-label text-label-md text-light-primary hover:text-accent-blue hover:underline -mt-2 transition-colors cursor-pointer"
          >
            Preview extracted list
          </button>
        )}
      </main>

      {/* 3 Crucial Action Buttons: Export CSV (N), Add More, Clear */}
      <motion.footer
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.22 }}
        className="flex flex-col gap-gutter-sm pt-gutter-sm"
      >
        <motion.button
          type="button"
          data-testid="export-csv-btn"
          disabled={records.length === 0}
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.98 }}
          onClick={handleExport}
          className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded-full bg-gradient-to-r from-[#065A4B] via-[#076453] to-[#0B7763] text-light-on-primary font-label text-label-lg shadow-[0_10px_22px_-10px_rgba(7,100,83,0.5)] hover:from-[#076453] hover:to-[#118670] disabled:opacity-50 transition-all duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 cursor-pointer"
        >
          {downloaded ? (
            <Check className="w-[18px] h-[18px]" aria-hidden="true" />
          ) : (
            <Download className="w-[18px] h-[18px]" aria-hidden="true" />
          )}
          <span>{downloaded ? 'CSV Downloaded!' : `Export CSV (${records.length})`}</span>
        </motion.button>

        <div className="grid grid-cols-2 gap-gutter-sm">
          <motion.button
            type="button"
            data-testid="add-more-btn"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.97 }}
            onClick={onAddMore}
            className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md hover:border-light-primary/60 hover:bg-light-surface-container-low transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
          >
            <Plus className="w-[17px] h-[17px] text-light-primary" aria-hidden="true" />
            <span>Add More</span>
          </motion.button>

          <motion.button
            type="button"
            data-testid="clear-session-btn"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => setConfirmClear(true)}
            className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface-variant font-label text-label-md hover:bg-light-error-container hover:text-light-on-error-container hover:border-light-error transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
          >
            <Trash2 className="w-[16px] h-[16px]" aria-hidden="true" />
            <span>Clear</span>
          </motion.button>
        </div>

        <div className="flex justify-center pt-gutter-xs">
          <button
            type="button"
            data-testid="report-bug-link"
            onClick={onOpenBugReport}
            className="font-label text-label-sm text-light-outline hover:text-light-primary hover:underline transition-colors cursor-pointer py-0.5"
          >
            Report a bug
          </button>
        </div>
      </motion.footer>

      {/* Clear Confirmation Pop-up Modal */}
      <AnimatePresence>
        {confirmClear && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setConfirmClear(false)}
            className="fixed inset-0 z-50 flex items-center justify-center p-page-margin bg-light-on-surface/35 backdrop-blur-[2px]"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="clear-confirm-title"
              data-testid="clear-confirm-dialog"
              initial={{ opacity: 0, scale: 0.94, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 6 }}
              transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[320px] rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-gutter-xl shadow-[0_24px_48px_-16px_rgba(24,28,27,0.32)] flex flex-col items-center text-center gap-gutter-md"
            >
              <span
                className="w-11 h-11 rounded-full bg-light-error-container text-light-error flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <Trash2 className="w-[20px] h-[20px]" />
              </span>

              <div className="flex flex-col gap-gutter-xs">
                <h3
                  id="clear-confirm-title"
                  className="font-headline text-title-lg text-light-on-surface"
                >
                  Clear {records.length} saved {records.length === 1 ? 'doctor' : 'doctors'}?
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant text-pretty">
                  This removes all extracted records from the current session and cannot be undone.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-gutter-sm w-full pt-gutter-xs">
                <button
                  type="button"
                  data-testid="cancel-clear-btn"
                  onClick={() => setConfirmClear(false)}
                  className="inline-flex items-center justify-center rounded-full bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="confirm-clear-btn"
                  onClick={() => {
                    setConfirmClear(false);
                    onClear();
                  }}
                  className="inline-flex items-center justify-center rounded-full bg-light-error px-gutter-md py-gutter-sm font-label text-label-md text-light-on-error hover:opacity-95 cursor-pointer"
                >
                  Clear all
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
