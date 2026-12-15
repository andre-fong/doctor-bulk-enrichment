import { Fragment, useMemo } from 'react';
import {
  AlertTriangle,
  Pause,
  Play,
  RefreshCw,
  Settings,
  ShieldAlert,
  SkipForward,
  Square,
  User,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { JobPhase, PauseReason } from '../../../lib/types/job';
import {
  computeOrganicOrbitNodes,
  DEFAULT_MAX_RADIUS,
  DEFAULT_MIN_RADIUS,
  DEFAULT_STAGE_SIZE,
} from '../utils/orbitLayout';
import type { ActiveOrbitWave } from '../utils/waveState';
import { AppHeader } from './AppHeader';

export interface PendingOrbitSlot {
  key: string;
  waveId: string;
  waveIndex: number;
  indexInWave: number;
  seed: number;
  capacity: number;
  label: string;
}

interface ExtractingViewProps {
  siteProfile: string;
  jobPhase: JobPhase;
  pauseReason: PauseReason | null;
  debugMode: boolean;
  onToggleDebug: () => void;
  activeWaves: ActiveOrbitWave[];
  pendingSlot: PendingOrbitSlot | null;
  currentWaveIndex: number;
  totalWavesOnPage: number;
  pageCompletedCount: number;
  pageTotalCount: number;
  isLaunching: boolean;
  totalSaved: number;
  currentPage: number;
  targetPages: number | null;
  userCap: number;
  isIndeterminate: boolean;
  progressPercent: number;
  statusTitle: string;
  statusSub: string;
  statusMessage: string;
  warningsCount: number;
  skippedCount: number;
  minDelayMs: number;
  maxDelayMs: number;
  activeSelector: string;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onOpenSettings: () => void;
  onOpenBugReport: () => void;
}

const STAGE_SIZE = DEFAULT_STAGE_SIZE;
const CENTER = STAGE_SIZE / 2;

const BLOB_SPRING = {
  type: 'spring' as const,
  stiffness: 200,
  damping: 23,
  mass: 0.92,
};

export function ExtractingView({
  siteProfile,
  jobPhase,
  pauseReason,
  debugMode,
  onToggleDebug,
  activeWaves,
  pendingSlot,
  currentWaveIndex,
  totalWavesOnPage,
  pageCompletedCount,
  pageTotalCount,
  isLaunching,
  totalSaved,
  currentPage,
  targetPages,
  userCap,
  isIndeterminate,
  progressPercent,
  statusTitle,
  statusSub,
  statusMessage,
  warningsCount,
  skippedCount,
  minDelayMs,
  maxDelayMs,
  activeSelector,
  onPause,
  onResume,
  onStop,
  onOpenSettings,
  onOpenBugReport,
}: ExtractingViewProps) {
  const isBlocked = jobPhase === 'PAUSED_BLOCKED';
  const isPausedUser = jobPhase === 'PAUSED_USER';
  const isPaused = isBlocked || isPausedUser;

  const showIssuesRow = debugMode || warningsCount > 0 || skippedCount > 0;
  const showWarningBadge = debugMode || warningsCount > 0;
  const showSkippedBadge = debugMode || skippedCount > 0;

  const hasAbsorbingWave = activeWaves.some((w) => w.absorbing);

  const waveLayouts = useMemo(
    () =>
      activeWaves.map((wave) => ({
        wave,
        nodes: computeOrganicOrbitNodes(
          Math.max(wave.capacity, wave.doctors.length),
          wave.seed,
          {
            stageSize: STAGE_SIZE,
            minRadius: DEFAULT_MIN_RADIUS,
            maxRadius: DEFAULT_MAX_RADIUS,
            edgePadding: 24,
            minPairDistance: 46,
          }
        ),
      })),
    [activeWaves]
  );

  // Compute exact reserved orbit position for the doctor currently being scanned
  const activePending = useMemo(() => {
    if (isLaunching || !pendingSlot) return null;
    const slotAlreadyFilled = activeWaves.some(
      (w) =>
        w.waveId === pendingSlot.waveId &&
        !w.absorbing &&
        w.doctors.length > pendingSlot.indexInWave
    );
    if (slotAlreadyFilled) return null;

    const nodes = computeOrganicOrbitNodes(
      Math.max(pendingSlot.capacity, pendingSlot.indexInWave + 1),
      pendingSlot.seed,
      {
        stageSize: STAGE_SIZE,
        minRadius: DEFAULT_MIN_RADIUS,
        maxRadius: DEFAULT_MAX_RADIUS,
        edgePadding: 24,
        minPairDistance: 46,
      }
    );
    const node = nodes[pendingSlot.indexInWave];
    if (!node) return null;
    return { slot: pendingSlot, node };
  }, [activeWaves, isLaunching, pendingSlot]);

  return (
    <div className="flex-1 flex flex-col justify-between gap-gutter-md">
      <span className="sr-only" data-testid="job-phase">
        {jobPhase}
      </span>

      <AppHeader
        siteProfile={siteProfile}
        rightAction="debug"
        debugMode={debugMode}
        onToggleDebug={onToggleDebug}
      />

      {/* Central Living Blob + Non-blocking Overlapping Wave Avatars */}
      <main className="flex-1 flex flex-col items-center justify-center gap-gutter-sm">
        <div
          data-testid="extraction-stage"
          className="relative w-full max-w-[324px] aspect-square flex items-center justify-center shrink-0"
          aria-label="Doctor profiles being collected"
        >
          {/* Launch Iridescent Ripple when Start Button morphs into Blob */}
          <AnimatePresence>
            {isLaunching && (
              <motion.div
                key="launch-ripple"
                initial={{ scale: 0.55, opacity: 0.85 }}
                animate={{ scale: 2.1, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
                className="absolute w-28 h-28 rounded-full border-2 border-accent-blue/60 pointer-events-none"
                style={{
                  boxShadow:
                    '0 0 28px rgba(16,185,129,0.28), 0 0 24px rgba(59,147,247,0.26)',
                }}
                aria-hidden="true"
              />
            )}
          </AnimatePresence>

          {/* Soft Organic Curved Tether Filaments SVG */}
          <svg
            id="tether-svg"
            viewBox={`0 0 ${STAGE_SIZE} ${STAGE_SIZE}`}
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            {waveLayouts.map(({ wave, nodes }) => {
              const newestIndex = wave.visibleCount - 1;
              return (
                <Fragment key={wave.waveId}>
                  {nodes.map((node, idx) => {
                    const isVisible =
                      !isLaunching &&
                      !wave.absorbing &&
                      idx < wave.visibleCount &&
                      idx < wave.doctors.length;
                    const isNewest = isVisible && idx === newestIndex;
                    const midX = (CENTER + node.x) / 2;
                    const midY = (CENTER + node.y) / 2;
                    const bend = idx % 2 === 0 ? 12 : -12;
                    const perpX = -Math.sin(node.angleRad) * bend;
                    const perpY = Math.cos(node.angleRad) * bend;
                    const pathD = `M ${CENTER} ${CENTER} Q ${(midX + perpX).toFixed(1)} ${(midY + perpY).toFixed(1)} ${node.x} ${node.y}`;

                    return (
                      <path
                        key={`${wave.waveId}-tether-${idx}`}
                        d={pathD}
                        fill="none"
                        stroke={
                          isNewest
                            ? '#1D6FE2'
                            : node.accentVariant === 'blue'
                              ? '#7AB3F5'
                              : '#88D5C0'
                        }
                        strokeWidth={isNewest ? '1.8' : '1.3'}
                        strokeDasharray="3.5 4.5"
                        strokeLinecap="round"
                        className={isVisible ? 'tether-flow' : ''}
                        style={{
                          opacity: isVisible ? (isNewest ? 0.92 : 0.6) : 0,
                          transition: 'opacity 360ms ease-out, stroke 360ms ease-out',
                        }}
                      />
                    );
                  })}
                </Fragment>
              );
            })}

            {/* Illusory dotted tether reaching the pending doctor slot currently being scanned */}
            {activePending && (() => {
              const { slot, node } = activePending;
              const midX = (CENTER + node.x) / 2;
              const midY = (CENTER + node.y) / 2;
              const bend = slot.indexInWave % 2 === 0 ? 12 : -12;
              const perpX = -Math.sin(node.angleRad) * bend;
              const perpY = Math.cos(node.angleRad) * bend;
              const pathD = `M ${CENTER} ${CENTER} Q ${(midX + perpX).toFixed(1)} ${(midY + perpY).toFixed(1)} ${node.x} ${node.y}`;

              return (
                <path
                  key="pending-orbit-tether"
                  data-testid="pending-orbit-tether"
                  d={pathD}
                  fill="none"
                  stroke="#3B93F7"
                  strokeWidth="1.5"
                  strokeDasharray="2 5"
                  strokeLinecap="round"
                  className={!isPaused ? 'tether-flow' : ''}
                  style={{
                    opacity: 0.72,
                    transition: 'opacity 220ms ease-out',
                  }}
                />
              );
            })()}
          </svg>

          {/* Layered Mint + Cerulean Breathing Halos (softly swell on absorption) */}
          <motion.div
            initial={{ opacity: 0, scale: 0.4 }}
            animate={{ opacity: 1, scale: hasAbsorbingWave ? 1.12 : 1 }}
            transition={{ duration: 0.55, ease: 'easeOut' }}
            className="blob-halo-outer absolute w-36 h-36 pointer-events-none"
            aria-hidden="true"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: hasAbsorbingWave ? 1.09 : 1 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className="blob-halo absolute w-[122px] h-[122px] rounded-full pointer-events-none"
            aria-hidden="true"
          />

          {/* Central Morphing Blob — continuously mounted with NO dynamic key so shape never stutters or resets */}
          <motion.div
            layoutId="extractor-core-blob"
            transition={BLOB_SPRING}
            style={{ borderRadius: 9999 }}
            className="relative z-10 w-[98px] h-[98px] flex items-center justify-center"
          >
            <div className="blob-core absolute inset-0 flex flex-col items-center justify-center text-light-on-primary">
              <AnimatePresence mode="wait" initial={false}>
                {isLaunching ? (
                  <motion.span
                    key="sync-icon"
                    initial={{ opacity: 0, scale: 0.5, rotate: -90 }}
                    animate={{ opacity: 1, scale: 1, rotate: 0 }}
                    exit={{ opacity: 0, scale: 0.5, rotate: 90 }}
                    transition={{ duration: 0.24, delay: 0.24, ease: 'easeOut' }}
                    className="inline-flex items-center justify-center"
                    aria-hidden="true"
                  >
                    <RefreshCw className="w-[28px] h-[28px] animate-spin" />
                  </motion.span>
                ) : (
                  <motion.div
                    key="saved-counter"
                    initial={{ opacity: 0, scale: 0.85 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.2 }}
                    className="flex flex-col items-center justify-center"
                  >
                    <span id="blob-count" className="font-headline text-headline-md tabular-nums">
                      {totalSaved}
                    </span>
                    <span className="font-label text-label-sm text-light-on-primary-container/95">
                      {isPaused ? 'paused' : 'saved'}
                    </span>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>

          {/* Organically Positioned & Slowly Hovering Doctor Avatars + Pending Dotted Placeholder */}
          <div id="avatar-ring" className="absolute inset-0 pointer-events-none">
            {waveLayouts.map(({ wave, nodes }) => {
              const newestIndex = wave.visibleCount - 1;
              return (
                <Fragment key={wave.waveId}>
                  {wave.doctors.map((doc, idx) => {
                    const node = nodes[idx];
                    if (!node) return null;

                    const isShown = !isLaunching && idx < wave.visibleCount;
                    if (!isShown && !wave.absorbing) return null;

                    const isNewest = isShown && !wave.absorbing && idx === newestIndex;
                    const dx = CENTER - node.x;
                    const dy = CENTER - node.y;

                    return (
                      <motion.div
                        key={`${wave.waveId}-${doc.id}`}
                        data-testid="doctor-avatar-node"
                        data-radius={node.radius}
                        data-wave={wave.waveId}
                        data-absorbing={wave.absorbing ? 'true' : 'false'}
                        style={{
                          left: `${(node.x / STAGE_SIZE) * 100}%`,
                          top: `${(node.y / STAGE_SIZE) * 100}%`,
                        }}
                        initial={{ opacity: 0.45, scale: 0.86, x: 0, y: 0 }}
                        animate={
                          wave.absorbing
                            ? {
                                opacity: 0,
                                scale: 0.2,
                                x: dx,
                                y: dy,
                                transition: {
                                  duration: 0.54,
                                  delay: idx * 0.028,
                                  ease: [0.4, 0, 0.2, 1],
                                },
                              }
                            : {
                                opacity: 1,
                                scale: isNewest ? 1.06 : 1,
                                x: 0,
                                y: 0,
                                transition: {
                                  type: 'spring',
                                  stiffness: 185,
                                  damping: 22,
                                  mass: 0.85,
                                },
                              }
                        }
                        className="absolute -ml-[20px] -mt-[20px] w-10 h-10"
                      >
                        {/* Slow, serene hover-in-place drift */}
                        <motion.div
                          animate={
                            !wave.absorbing
                              ? {
                                  x: [0, node.floatX],
                                  y: [0, node.floatY],
                                  rotate: [0, node.floatRotate],
                                }
                              : { x: 0, y: 0, rotate: 0 }
                          }
                          transition={{
                            duration: node.floatDuration,
                            delay: node.floatDelay * 0.25,
                            repeat: Infinity,
                            repeatType: 'mirror',
                            ease: 'easeInOut',
                          }}
                          title={doc.name}
                          className={`relative w-10 h-10 rounded-full flex items-center justify-center transition-colors duration-300 ${
                            isNewest
                              ? 'bg-accent-blue-soft border-2 border-accent-blue text-accent-blue-ink shadow-[0_6px_16px_-4px_rgba(29,111,226,0.42)]'
                              : node.accentVariant === 'blue'
                                ? 'bg-light-surface-container-lowest border border-accent-blue/70 text-accent-blue-ink shadow-[0_4px_12px_-4px_rgba(29,111,226,0.22)]'
                                : 'bg-light-surface-container-lowest border border-light-primary/80 text-light-primary shadow-[0_4px_12px_-4px_rgba(7,100,83,0.2)]'
                          }`}
                        >
                          {isNewest && (
                            <span
                              className="scan-ping-ring absolute inset-0 rounded-full border-2 border-accent-blue pointer-events-none"
                              aria-hidden="true"
                            />
                          )}
                          <span className="font-label text-label-md select-none">{doc.initials}</span>
                        </motion.div>
                      </motion.div>
                    );
                  })}
                </Fragment>
              );
            })}

            {/* Pending Doctor Dotted Ghost Node waiting to be filled */}
            <AnimatePresence>
              {activePending && (
                <motion.div
                  key={activePending.slot.key}
                  data-testid="pending-doctor-node"
                  data-wave={activePending.slot.waveId}
                  style={{
                    left: `${(activePending.node.x / STAGE_SIZE) * 100}%`,
                    top: `${(activePending.node.y / STAGE_SIZE) * 100}%`,
                  }}
                  initial={{ opacity: 0, scale: 0.72 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.14 } }}
                  transition={{ type: 'spring', stiffness: 200, damping: 24 }}
                  className="absolute -ml-[20px] -mt-[20px] w-10 h-10"
                >
                  <div
                    title={`Scanning ${activePending.slot.label}...`}
                    className={`w-10 h-10 rounded-full border-2 border-dotted border-accent-blue/80 bg-accent-blue-soft/45 text-accent-blue/85 flex items-center justify-center shadow-[0_4px_14px_-4px_rgba(59,147,247,0.24)] ${
                      !isPaused ? 'pending-orbit-ring' : ''
                    }`}
                  >
                    <User className="w-[17px] h-[17px]" strokeWidth={1.9} aria-hidden="true" />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Calm, completely static status text for effortless legibility */}
        <div className="text-center w-full max-w-[320px] flex flex-col gap-gutter-xs min-h-[54px] justify-center px-1">
          <p
            id="status-title"
            title={statusTitle}
            className="font-title text-title-md text-light-on-surface truncate w-full"
          >
            {statusTitle}
          </p>
          <p
            id="status-sub"
            className="font-body text-body-sm text-light-on-surface-variant text-pretty"
          >
            {statusSub}
          </p>
        </div>
      </main>

      {/* Clean Progress & Paused / Debug Footer */}
      <motion.footer
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, delay: 0.1, ease: [0.2, 0, 0, 1] }}
        className="flex flex-col gap-gutter-md"
      >
        {/* Blocked / Action Required Card (streamlined: Resume + Stop) */}
        {isBlocked && (
          <section
            data-testid="blocked-banner"
            className="rounded-lg bg-warning-container border border-warning/40 p-gutter-md flex flex-col gap-gutter-sm text-on-warning-container shadow-xs"
          >
            <div className="flex items-start gap-gutter-sm">
              <ShieldAlert className="w-[18px] h-[18px] text-warning shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <p className="font-title text-title-md">Action Required — Extraction Paused</p>
                <p className="font-body text-body-sm mt-0.5 text-pretty">
                  {pauseReason?.message || statusMessage}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-gutter-sm pt-gutter-xs">
              <button
                type="button"
                data-testid="blocked-resume-btn"
                onClick={onResume}
                className="flex-1 inline-flex items-center justify-center gap-gutter-xs rounded-full bg-warning px-gutter-md py-gutter-sm font-label text-label-md text-on-warning hover:opacity-95 cursor-pointer"
              >
                <Play className="w-[14px] h-[14px] fill-current" aria-hidden="true" />
                <span>I Solved It — Resume</span>
              </button>
              <button
                type="button"
                data-testid="stop-btn"
                onClick={onStop}
                className="inline-flex items-center justify-center gap-gutter-xs rounded-full bg-light-surface-container-lowest/80 border border-warning/30 px-gutter-md py-gutter-sm font-label text-label-md text-on-warning-container hover:bg-light-error-container hover:text-light-on-error-container cursor-pointer"
              >
                <Square className="w-[13px] h-[13px]" aria-hidden="true" />
                <span>Stop &amp; finish</span>
              </button>
            </div>
            <div className="flex justify-center">
              <button
                type="button"
                data-testid="report-bug-link"
                onClick={onOpenBugReport}
                className="font-label text-label-sm text-on-warning-container/80 hover:text-on-warning-container hover:underline transition-colors cursor-pointer"
              >
                Report a bug
              </button>
            </div>
          </section>
        )}

        {/* User-Paused Card (streamlined: Resume + Stop & finish + compact Delays chip) */}
        {isPausedUser && (
          <section
            data-testid="paused-banner"
            className="rounded-lg bg-accent-blue-soft/75 border border-accent-blue/35 p-gutter-md flex flex-col gap-gutter-sm text-accent-blue-ink shadow-xs"
          >
            <div className="flex items-center justify-between gap-gutter-sm">
              <div className="min-w-0">
                <p className="font-title text-title-md">Extraction Paused</p>
                <p className="font-body text-body-sm opacity-90 truncate">
                  Resume anytime, adjust delays, or stop to export.
                </p>
              </div>
              <button
                type="button"
                data-testid="paused-settings-btn"
                onClick={onOpenSettings}
                aria-label="Open settings while paused"
                className="inline-flex items-center gap-gutter-xs rounded-md bg-light-surface-container-lowest border border-accent-blue/30 px-gutter-sm py-1.5 font-label text-label-sm text-accent-blue-ink hover:border-accent-blue cursor-pointer shrink-0"
              >
                <Settings className="w-[14px] h-[14px]" aria-hidden="true" />
                <span>Delays</span>
              </button>
            </div>
            <div className="grid grid-cols-2 gap-gutter-sm">
              <button
                type="button"
                data-testid="resume-btn"
                onClick={onResume}
                className="inline-flex items-center justify-center gap-gutter-xs rounded-full bg-light-primary px-gutter-md py-gutter-sm font-label text-label-md text-light-on-primary hover:bg-light-primary-container cursor-pointer"
              >
                <Play className="w-[14px] h-[14px] fill-current" aria-hidden="true" />
                <span>Resume</span>
              </button>
              <button
                type="button"
                data-testid="stop-btn"
                onClick={onStop}
                className="inline-flex items-center justify-center gap-gutter-xs rounded-full bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-gutter-sm font-label text-label-md text-light-on-surface-variant hover:bg-light-error-container hover:text-light-on-error-container hover:border-light-error cursor-pointer"
              >
                <Square className="w-[13px] h-[13px]" aria-hidden="true" />
                <span>Stop &amp; finish</span>
              </button>
            </div>
            <div className="flex justify-center">
              <button
                type="button"
                data-testid="report-bug-link"
                onClick={onOpenBugReport}
                className="font-label text-label-sm text-accent-blue-ink/80 hover:text-accent-blue-ink hover:underline transition-colors cursor-pointer"
              >
                Report a bug
              </button>
            </div>
          </section>
        )}

        <article className="rounded-lg bg-light-surface-container-lowest/95 border border-light-outline-variant/80 p-gutter-lg flex flex-col gap-gutter-md shadow-[0_6px_20px_-10px_rgba(7,100,83,0.12)]">
          <div className="grid grid-cols-2 gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-variant">
                Total extracted
              </span>
              <span
                id="stat-extracted"
                data-testid="stat-extracted"
                className="font-headline text-display-md-mobile text-light-primary tabular-nums"
              >
                {totalSaved}
              </span>
            </div>
            <div className="flex flex-col gap-gutter-xs text-right">
              <span className="font-label text-label-md text-light-on-surface-variant">
                Page progress
              </span>
              <span
                id="stat-page"
                data-testid="page-progress"
                className="font-headline text-headline-md text-light-on-surface tabular-nums mt-1"
              >
                {targetPages !== null ? `${currentPage} / ${targetPages}` : `Page ${currentPage}`}
              </span>
              {pageTotalCount > 0 ? (
                <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                  {pageCompletedCount} / {pageTotalCount} on page
                  {targetPages === null ? ` · cap ${userCap}` : ''}
                </span>
              ) : (
                targetPages === null && (
                  <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                    cap {userCap} pages
                  </span>
                )
              )}
            </div>
          </div>

          {/* Gradient Emerald-to-Blue Linear Progress Bar */}
          <div
            className="w-full h-2.5 rounded-full bg-light-surface-container-high overflow-hidden"
            role="progressbar"
            aria-valuenow={isIndeterminate ? undefined : progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            {isIndeterminate ? (
              <div
                id="progress-bar"
                data-indeterminate="true"
                className="h-full w-1/3 rounded-full bg-gradient-to-r from-light-primary via-[#14887A] to-accent-blue-bright progress-indeterminate"
              />
            ) : (
              <div
                id="progress-bar"
                data-indeterminate="false"
                className="h-full rounded-full bg-gradient-to-r from-light-primary via-[#14887A] to-accent-blue-bright transition-all duration-surface-enter ease-surface-enter"
                style={{ width: `${progressPercent}%` }}
              />
            )}
          </div>

          {/* Conditional Warnings & Skipped */}
          {showIssuesRow && (
            <div
              id="conditional-issues"
              className="flex items-center justify-center gap-gutter-sm pt-gutter-xs border-t border-light-outline-variant/50"
            >
              {showWarningBadge && (
                <span
                  id="badge-warnings"
                  role="status"
                  className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-warning-container text-on-warning-container"
                >
                  <AlertTriangle className="w-[14px] h-[14px]" aria-hidden="true" />
                  <span
                    id="warnings-text"
                    data-testid="stat-warnings"
                    className="font-label text-label-md tabular-nums"
                  >
                    {warningsCount} {warningsCount === 1 ? 'warning' : 'warnings'}
                  </span>
                </span>
              )}

              {showSkippedBadge && (
                <span
                  id="badge-skipped"
                  role="status"
                  className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-light-error-container text-light-on-error-container"
                >
                  <SkipForward className="w-[14px] h-[14px]" aria-hidden="true" />
                  <span
                    id="skipped-text"
                    data-testid="stat-skipped"
                    className="font-label text-label-md tabular-nums"
                  >
                    {skippedCount} skipped
                  </span>
                </span>
              )}
            </div>
          )}
        </article>

        {/* Dev Debug Drawer (Visible when Debug Mode is enabled) */}
        <AnimatePresence initial={false}>
          {debugMode && (
            <motion.section
              id="dev-debug-panel"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.2 }}
              aria-label="Developer debug information"
              className="rounded-lg bg-light-surface-container-low border border-light-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
            >
              <div className="flex items-center justify-between gap-gutter-sm">
                <span className="font-mono text-mono-sm text-accent-blue">DEBUG MODE</span>
                <span
                  id="debug-item-index"
                  data-testid="stat-item"
                  className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums"
                >
                  Item {pageCompletedCount}/{pageTotalCount}
                  {totalWavesOnPage > 1 ? ` · Wave ${currentWaveIndex + 1}/${totalWavesOnPage}` : ''}{' '}
                  · {minDelayMs}–{maxDelayMs}ms
                </span>
              </div>
              <div
                id="debug-log"
                className="font-mono text-mono-sm text-light-on-surface-variant flex flex-col gap-gutter-xs"
              >
                <span className="truncate">phase: {jobPhase}</span>
                <span className="truncate">profile: {siteProfile}</span>
                <span className="truncate">selector: {activeSelector}</span>
                <span className="truncate" title={statusMessage}>
                  status: {statusMessage}
                </span>
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        {/* Calm Running Controls Footer */}
        {!isPaused && (
          <div className="flex items-center justify-center gap-gutter-xl">
            <button
              type="button"
              data-testid="pause-btn"
              onClick={onPause}
              className="inline-flex items-center gap-gutter-xs font-label text-label-md text-light-on-surface-variant hover:text-light-primary transition-colors cursor-pointer py-1"
            >
              <Pause className="w-[14px] h-[14px]" aria-hidden="true" />
              <span>Pause</span>
            </button>
            <span className="text-light-outline-variant" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              data-testid="stop-btn"
              onClick={onStop}
              className="font-label text-label-md text-light-on-surface-variant hover:text-accent-blue transition-colors cursor-pointer py-1"
            >
              Stop &amp; finish
            </button>
          </div>
        )}
      </motion.footer>
    </div>
  );
}
