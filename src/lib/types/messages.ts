import type {
  JobConfig,
  JobState,
  PageDetectionSummary,
  PauseReason,
  PendingItem,
} from './job';
import type { SiteProfile } from './profile';
import type { DoctorCoreFields, DoctorRecord, SkippedItem } from './schema';

export interface KvPair {
  label: string;
  value: string;
  source: 'table' | 'dl' | 'label' | 'strong' | 'heading' | 'grid' | 'icon' | 'summary' | 'override';
}

export interface ExtractedDetailPayload {
  url: string;
  headingName: string;
  pairs: KvPair[];
  emails: string[];
  phones: string[];
  overrideValues: Partial<DoctorCoreFields>;
  httpStatus?: number;
  emptyOrErrorPage?: boolean;
  blockDetected?: PauseReason;
}

export interface ScanItemsResult {
  summary: PageDetectionSummary;
  pageFingerprint: string;
  activePageNumber?: number | null;
  items: PendingItem[];
  blockDetected?: PauseReason;
}

export interface ReturnToListResult {
  ok: boolean;
  navigating?: boolean;
}

export interface ClickItemResult {
  outcome: 'modal_extracted' | 'spa_extracted' | 'navigating' | 'no_inpage_change' | 'error';
  detail?: ExtractedDetailPayload;
  returnedToList?: boolean;
  error?: string;
}

export interface AdvancePaginationResult {
  outcome: 'advanced' | 'navigating' | 'no_change' | 'no_control' | 'error';
  kind?: string;
  newPageFingerprint?: string;
  error?: string;
}

export type PickerMode = 'list' | 'detail';

export type PanelToBgMessage =
  | { type: 'GET_STATE' }
  | { type: 'SCAN_TAB'; tabId: number }
  | { type: 'TOGGLE_HIGHLIGHT'; tabId: number; enabled: boolean }
  | { type: 'START_PICKER'; tabId: number; mode: PickerMode; existingProfileId?: string }
  | { type: 'CANCEL_PICKER'; tabId: number }
  | { type: 'START_JOB'; tabId: number; config: JobConfig }
  | { type: 'PAUSE_JOB' }
  | { type: 'RESUME_JOB' }
  | { type: 'STOP_JOB' }
  | { type: 'CLEAR_SESSION' }
  | { type: 'GET_RECORDS' }
  | { type: 'GET_SKIPPED' }
  | { type: 'GET_PROFILES' }
  | { type: 'SAVE_PROFILE'; profile: SiteProfile }
  | { type: 'DELETE_PROFILE'; profileId: string }
  | { type: 'IMPORT_PROFILES'; profiles: SiteProfile[] }
  | { type: 'UPDATE_CONFIG'; config: Partial<JobConfig> }
  | { type: 'GET_RECENT_ERRORS' }
  | { type: 'RECORD_RUNTIME_ERROR'; entry: string };

export type BgToContentMessage =
  | { type: 'PING' }
  | { type: 'DETECT_PAGE'; profile?: SiteProfile }
  | { type: 'SET_HIGHLIGHT'; enabled: boolean; profile?: SiteProfile }
  | { type: 'START_VISUAL_PICKER'; mode: PickerMode; existingProfile?: SiteProfile }
  | { type: 'STOP_VISUAL_PICKER' }
  | { type: 'SCAN_RESULT_ITEMS'; profile?: SiteProfile; waitForItemsMs?: number }
  | { type: 'CLICK_RESULT_ITEM'; indexOnPage: number; fingerprint: string; profile?: SiteProfile }
  | { type: 'EXTRACT_DETAIL_PAGE'; profile?: SiteProfile }
  | { type: 'RETURN_TO_LIST'; profile?: SiteProfile; expectedFingerprint?: string; expectedListUrl?: string }
  | { type: 'ADVANCE_PAGINATION'; profile?: SiteProfile; previousFingerprint: string }
  | {
      type: 'NAVIGATE_TO_PAGE';
      profile?: SiteProfile;
      targetPageNumber: number | null;
      previousFingerprint: string;
    }
  | { type: 'CHECK_BLOCK_STATE' };

export type ContentToBgMessage =
  | { type: 'PICKER_COMPLETED'; profile: SiteProfile }
  | { type: 'PICKER_CANCELLED' }
  | { type: 'RECORD_RUNTIME_ERROR'; entry: string };

export type BgBroadcastMessage =
  | { type: 'JOB_STATE_UPDATED'; state: JobState }
  | { type: 'RECORDS_UPDATED'; records: DoctorRecord[]; skipped: SkippedItem[] }
  | { type: 'DETECTION_UPDATED'; tabId: number; summary: PageDetectionSummary }
  | { type: 'PROFILES_UPDATED'; profiles: SiteProfile[] };
