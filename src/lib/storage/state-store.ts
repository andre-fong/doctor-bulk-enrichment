import { browser } from 'wxt/browser';
import {
  createInitialJobState,
  DEFAULT_JOB_CONFIG,
  type JobConfig,
  type JobState,
} from '../types/job';
import type { SiteProfile } from '../types/profile';

const JOB_STATE_KEY = 'mde_job_state';
const JOB_CONFIG_KEY = 'mde_job_config';
const SITE_PROFILES_KEY = 'mde_site_profiles';

export async function loadJobConfig(): Promise<JobConfig> {
  const result = await browser.storage.local.get(JOB_CONFIG_KEY);
  const stored = result[JOB_CONFIG_KEY] as Partial<JobConfig> | undefined;
  return {
    ...DEFAULT_JOB_CONFIG,
    ...(stored ?? {}),
  };
}

export async function saveJobConfig(config: JobConfig): Promise<void> {
  await browser.storage.local.set({ [JOB_CONFIG_KEY]: config });
}

export async function loadJobState(): Promise<JobState> {
  const [stateRes, config] = await Promise.all([
    browser.storage.local.get(JOB_STATE_KEY),
    loadJobConfig(),
  ]);
  const stored = stateRes[JOB_STATE_KEY] as Partial<JobState> | undefined;
  const initial = createInitialJobState(config);
  if (!stored) return initial;
  return {
    ...initial,
    ...stored,
    config: {
      ...config,
      ...(stored.config ?? {}),
    },
    stats: {
      ...initial.stats,
      ...(stored.stats ?? {}),
    },
    processedItemKeys: Array.isArray(stored.processedItemKeys) ? stored.processedItemKeys : [],
    completedPageFingerprints: Array.isArray(stored.completedPageFingerprints)
      ? stored.completedPageFingerprints
      : [],
  };
}

export async function saveJobState(state: JobState): Promise<void> {
  const next: JobState = {
    ...state,
    updatedAt: new Date().toISOString(),
  };
  await browser.storage.local.set({ [JOB_STATE_KEY]: next });
}

export async function resetJobState(): Promise<JobState> {
  const config = await loadJobConfig();
  const initial = createInitialJobState(config);
  await saveJobState(initial);
  return initial;
}

export async function loadProfiles(): Promise<SiteProfile[]> {
  const result = await browser.storage.local.get(SITE_PROFILES_KEY);
  const stored = result[SITE_PROFILES_KEY] as SiteProfile[] | undefined;
  return Array.isArray(stored) ? stored : [];
}

export async function saveProfiles(profiles: SiteProfile[]): Promise<void> {
  await browser.storage.local.set({ [SITE_PROFILES_KEY]: profiles });
}

export async function upsertProfile(profile: SiteProfile): Promise<SiteProfile[]> {
  const profiles = await loadProfiles();
  const idx = profiles.findIndex((p) => p.id === profile.id);
  const updated = { ...profile, updatedAt: new Date().toISOString() };
  if (idx >= 0) {
    profiles[idx] = updated;
  } else {
    profiles.push(updated);
  }
  await saveProfiles(profiles);
  return profiles;
}

export async function deleteProfile(profileId: string): Promise<SiteProfile[]> {
  const profiles = await loadProfiles();
  const next = profiles.filter((p) => p.id !== profileId);
  await saveProfiles(next);
  return next;
}
