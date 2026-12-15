import type { DetailMode } from './profile';
import type { CoreFieldName, DoctorCoreFields } from './schema';

export type JobPhase =
  | 'IDLE'
  | 'RUNNING_SCAN_PAGE'
  | 'RUNNING_EXTRACT_ITEM'
  | 'RUNNING_WAIT_DETAIL'
  | 'RUNNING_EXTRACT_DETAIL'
  | 'RUNNING_RETURN_TO_LIST'
  | 'RUNNING_RESTORE_PAGE'
  | 'RUNNING_WAIT_RESTORE_PAGE'
  | 'RUNNING_ADVANCE_PAGE'
  | 'RUNNING_WAIT_NEXT_PAGE'
  | 'PAUSED_USER'
  | 'PAUSED_BLOCKED'
  | 'STOPPED'
  | 'COMPLETED';

export interface JobConfig {
  maxPages: number;
  allPages: boolean;
  allPagesCap: number;
  minDelayMs: number;
  maxDelayMs: number;
  includeMetadata: boolean;
}

export const DEFAULT_JOB_CONFIG: JobConfig = {
  maxPages: 5,
  allPages: false,
  allPagesCap: 100,
  minDelayMs: 1000,
  maxDelayMs: 2500,
  includeMetadata: true,
};

export interface PauseReason {
  kind: 'captcha' | 'http_block' | 'login_redirect' | 'manual';
  message: string;
  url: string;
  detectedAt: string;
}

export interface PageDetectionSummary {
  url: string;
  containerType: 'table' | 'list' | 'dl' | 'cards' | 'aria' | 'profile' | 'none';
  itemCount: number;
  hasNext: boolean;
  nextKind: 'profile' | 'rel-next' | 'multilingual-next' | 'server-batch' | 'numeric' | 'load-more' | 'none';
  nextLabel: string;
  matchedProfileId?: string;
  matchedProfileName?: string;
  confidence: number;
  detectedTotalPages?: number;
  detectedTotalItems?: number;
  totalPagesIsExact?: boolean;
  blockDetected?: PauseReason;
}

export interface PendingItem {
  fingerprint: string;
  summaryData: Partial<DoctorCoreFields>;
  summaryUnmapped: Record<string, string>;
  summaryEmails: string[];
  summaryPhones: string[];
  profileUrl: string;
  sourcePageUrl: string;
  triggerKind: 'background-tab' | 'interactive';
  preferredMode: DetailMode;
  indexOnPage: number;
  summarySnippet: string;
}

export interface JobStats {
  extracted: number;
  duplicatesSkipped: number;
  skippedOrErrors: number;
  warningsCount: number;
}

export interface JobState {
  phase: JobPhase;
  config: JobConfig;
  sourceTabId: number | null;
  sourceOrigin: string;
  sourceListUrl: string;
  detailTabId: number | null;
  spawnedTabId: number | null;
  preferInteractiveDetail: boolean;
  activeProfileId: string | null;
  currentPage: number;
  currentPageItemCount: number;
  currentPageItemIndex: number;
  currentPageCompletedCount: number;
  currentPageHasNext: boolean;
  completedPagesItemTotal: number;
  baselineItemsPerPage: number | null;
  detectedTotalPages: number | null;
  detectedTotalItems: number | null;
  totalPagesIsExact: boolean;
  processedItemKeys: string[];
  completedPageFingerprints: string[];
  lastPageFingerprint: string;
  targetPageFingerprint: string;
  targetUiPageNumber: number | null;
  needsPageRestore: boolean;
  restoreAttempts: number;
  remainingOnPageBeforeClick: number;
  pendingItem: PendingItem | null;
  stats: JobStats;
  pauseReason: PauseReason | null;
  statusMessage: string;
  startedAt: string | null;
  updatedAt: string;
}

export function createInitialJobState(config: JobConfig = { ...DEFAULT_JOB_CONFIG }): JobState {
  return {
    phase: 'IDLE',
    config: { ...config },
    sourceTabId: null,
    sourceOrigin: '',
    sourceListUrl: '',
    detailTabId: null,
    spawnedTabId: null,
    preferInteractiveDetail: false,
    activeProfileId: null,
    currentPage: 0,
    currentPageItemCount: 0,
    currentPageItemIndex: 0,
    currentPageCompletedCount: 0,
    currentPageHasNext: false,
    completedPagesItemTotal: 0,
    baselineItemsPerPage: null,
    detectedTotalPages: null,
    detectedTotalItems: null,
    totalPagesIsExact: false,
    processedItemKeys: [],
    completedPageFingerprints: [],
    lastPageFingerprint: '',
    targetPageFingerprint: '',
    targetUiPageNumber: null,
    needsPageRestore: false,
    restoreAttempts: 0,
    remainingOnPageBeforeClick: 0,
    pendingItem: null,
    stats: {
      extracted: 0,
      duplicatesSkipped: 0,
      skippedOrErrors: 0,
      warningsCount: 0,
    },
    pauseReason: null,
    statusMessage: 'Ready. Open a medical directory search results page to begin.',
    startedAt: null,
    updatedAt: new Date().toISOString(),
  };
}

export function isRunningPhase(phase: JobPhase): boolean {
  return phase.startsWith('RUNNING_');
}

export type WarningField = CoreFieldName;
