import type { SiteProfile } from '../types/profile';

function globToRegex(pattern: string): RegExp {
  const escaped = pattern
    .trim()
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i');
}

function matchHostname(profileHostname: string, actualHostname: string): number {
  const normProfile = profileHostname.trim().toLowerCase();
  const normActual = actualHostname.trim().toLowerCase();
  if (!normProfile) return 0;
  if (normProfile === normActual) return 100;
  if (normProfile.startsWith('*.')) {
    const suffix = normProfile.slice(2);
    if (normActual === suffix || normActual.endsWith(`.${suffix}`)) {
      return 60 + suffix.length;
    }
  }
  if (globToRegex(normProfile).test(normActual)) {
    return 40;
  }
  return 0;
}

function matchPath(pathPattern: string, pathnameWithSearch: string, pathname: string): number {
  const normPattern = (pathPattern || '*').trim();
  if (normPattern === '*' || normPattern === '/*') {
    return 1;
  }
  const regex = globToRegex(normPattern);
  if (regex.test(pathnameWithSearch) || regex.test(pathname)) {
    // Prefer more specific patterns (fewer wildcards, longer literal prefix)
    return 20 + normPattern.replace(/\*/g, '').length;
  }
  return 0;
}

export function matchSiteProfile(urlString: string, profiles: SiteProfile[]): SiteProfile | undefined {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return undefined;
  }

  let best: { profile: SiteProfile; score: number } | undefined;
  const pathnameWithSearch = `${url.pathname}${url.search}${url.hash}`;

  for (const profile of profiles) {
    if (!profile.enabled) continue;
    const hostScore = matchHostname(profile.hostname, url.hostname);
    if (hostScore <= 0) continue;
    const pathScore = matchPath(profile.pathPattern || '*', pathnameWithSearch, url.pathname);
    if (pathScore <= 0) continue;

    const total = hostScore * 10 + pathScore;
    if (!best || total > best.score) {
      best = { profile, score: total };
    }
  }

  return best?.profile;
}
