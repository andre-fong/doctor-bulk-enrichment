import { MAX_ORBIT_WAVE_SIZE } from './orbitLayout';

export interface OrbitDoctorNode {
  id: string;
  name: string;
  initials: string;
}

export interface ActiveOrbitWave {
  waveId: string;
  pageNumber: number;
  waveIndex: number;
  seed: number;
  capacity: number;
  doctors: OrbitDoctorNode[];
  visibleCount: number;
  absorbing: boolean;
}

const ROLE_OR_CREDENTIAL_SUFFIX_RE =
  /\b(?:md|do|mbbs|phd|msc|frcpc|frcsc|ccfp|facs|facp|rn|np|pa|dds|dmd|chief|director|chair|head|professor|assoc(?:iate)?|assistant|specialist|consultant|physician|surgeon|doctor|fellow|resident|department|dept|division|clinic|hospital|centre|center|cardiology|neurology|pediatrics|medicine|surgery|psychiatry|oncology|orthopedic|dermatology|radiology|anesthesiology)\b/i;
const GENERIC_DISPLAY_TRIGGER_RE =
  /^(?:view|see|show|open|read|more|details?|profile|view\s+profile|view\s+details|full\s+profile|more\s+info(?:rmation)?|learn\s+more|select|click\s+here)$/i;

/**
 * Computes the deterministic layout slot capacity for a wave so orbiting avatars
 * and pending placeholders stay locked to fixed coordinates as doctors stream in.
 */
export function computeWaveCapacity(
  waveIndex: number,
  pageTotalCount: number,
  minVisibleInWave: number,
  waveSize = MAX_ORBIT_WAVE_SIZE
): number {
  const safeSize = Math.max(1, Math.floor(waveSize));
  const remainingOnPage =
    pageTotalCount > 0 ? Math.max(1, pageTotalCount - waveIndex * safeSize) : safeSize;
  return Math.min(safeSize, Math.max(remainingOnPage, minVisibleInWave));
}

/**
 * Formats a raw scraped doctor name into a concise, readable single-line label for live status UI,
 * stripping trailing position/specialty/credential separators and truncating gracefully.
 */
export function formatDoctorDisplayName(
  raw: string | undefined | null,
  fallback: string,
  maxLen = 36
): string {
  if (!raw) return fallback;
  const firstLine =
    raw
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .find(Boolean) ?? '';
  if (!firstLine) return fallback;

  let cleaned = firstLine.split(/\s+[|•·—–]\s+/)[0]?.trim() ?? firstLine;

  const commaParts = cleaned
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (commaParts.length >= 2) {
    const firstWordCount = commaParts[0].split(/\s+/).length;
    const tail = commaParts.slice(1).join(', ');
    if (
      commaParts.length >= 3 ||
      ROLE_OR_CREDENTIAL_SUFFIX_RE.test(tail) ||
      firstWordCount >= 2
    ) {
      cleaned = commaParts[0];
    }
  }

  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  if (!cleaned || GENERIC_DISPLAY_TRIGGER_RE.test(cleaned)) {
    return fallback;
  }

  if (cleaned.length <= maxLen) return cleaned;
  const slice = cleaned.slice(0, Math.max(1, maxLen - 1));
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = lastSpace >= Math.floor(maxLen * 0.5) ? slice.slice(0, lastSpace) : slice;
  return `${trimmed.trimEnd()}…`;
}

/**
 * Derives 1-2 uppercase initials from a physician's display name after stripping
 * common honorific prefixes and trailing credentials.
 */
export function getDoctorInitials(name: string): string {
  const withoutCreds = name.split(',')[0] ?? name;
  const cleaned = withoutCreds
    .trim()
    .replace(/^(?:(?:dr|prof|mr|mrs|ms|miss)\.?\s+)+/i, '')
    .trim();

  if (!cleaned) return 'DR';

  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    const chars = Array.from(parts[0].replace(/[^\p{L}\p{N}]/gu, ''));
    if (chars.length >= 2) {
      return `${chars[0]}${chars[1]}`.toLocaleUpperCase();
    }
    return (chars[0] ?? 'D').toLocaleUpperCase();
  }

  const first = Array.from(parts[0].replace(/[^\p{L}\p{N}]/gu, ''))[0] ?? '';
  const last = Array.from(parts[parts.length - 1].replace(/[^\p{L}\p{N}]/gu, ''))[0] ?? '';
  const combined = `${first}${last}`.toLocaleUpperCase();
  return combined || 'DR';
}

/**
 * Advances a page's active orbital waves by one real extracted doctor with ZERO blocking pause
 * between 10-doctor batches. When the previous wave is full (10 doctors) and doctor #11
 * arrives on the same page, the completed wave immediately transitions to `absorbing: true`
 * while the new wave spawns with doctor #11 on the exact same tick.
 */
export function advanceWaveForScannedDoctor(
  waves: ActiveOrbitWave[],
  doctor: OrbitDoctorNode,
  scannedIndexOnPage: number,
  pageTotalCount: number,
  absolutePageNumber: number,
  waveSize = MAX_ORBIT_WAVE_SIZE
): {
  nextWaves: ActiveOrbitWave[];
  absorbingWaveId: string | null;
  absorbingWaveIds: string[];
} {
  const safeSize = Math.max(1, Math.floor(waveSize));
  const waveIndex = Math.floor(scannedIndexOnPage / safeSize);
  const indexInWave = scannedIndexOnPage % safeSize;
  const waveId = `p${absolutePageNumber}-w${waveIndex}`;

  const targetCapacity = computeWaveCapacity(waveIndex, pageTotalCount, indexInWave + 1, safeSize);

  const existingActive = waves.find((w) => w.waveId === waveId && !w.absorbing);

  if (existingActive) {
    const alreadyPresent = existingActive.doctors.some((d) => d.id === doctor.id);
    const nextDoctors = alreadyPresent
      ? existingActive.doctors
      : [...existingActive.doctors, doctor];

    return {
      nextWaves: waves.map((w) =>
        w.waveId === waveId
          ? {
              ...w,
              capacity: Math.max(w.capacity, targetCapacity, nextDoctors.length),
              doctors: nextDoctors,
              visibleCount: nextDoctors.length,
            }
          : w
      ),
      absorbingWaveId: null,
      absorbingWaveIds: [],
    };
  }

  // Starting a brand-new wave: mark any non-absorbing prior waves as absorbing
  const absorbingWaveIds: string[] = [];
  const updatedExisting = waves.map((w) => {
    if (!w.absorbing) {
      absorbingWaveIds.push(w.waveId);
      return { ...w, absorbing: true };
    }
    return w;
  });

  const newWave: ActiveOrbitWave = {
    waveId,
    pageNumber: absolutePageNumber,
    waveIndex,
    seed: absolutePageNumber * 100 + waveIndex + 1,
    capacity: targetCapacity,
    doctors: [doctor],
    visibleCount: 1,
    absorbing: false,
  };

  return {
    nextWaves: [...updatedExisting, newWave],
    absorbingWaveId: absorbingWaveIds[0] ?? null,
    absorbingWaveIds,
  };
}

/**
 * Transitions all non-absorbing active waves into `absorbing: true` at page boundaries
 * or extraction completion.
 */
export function absorbActiveWaves(waves: ActiveOrbitWave[]): {
  nextWaves: ActiveOrbitWave[];
  absorbedWaveIds: string[];
} {
  const absorbedWaveIds: string[] = [];
  const nextWaves = waves.map((w) => {
    if (!w.absorbing) {
      absorbedWaveIds.push(w.waveId);
      return { ...w, absorbing: true };
    }
    return w;
  });
  return { nextWaves, absorbedWaveIds };
}
