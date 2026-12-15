export interface OrbitNodeLayout {
  index: number;
  x: number;
  y: number;
  radius: number;
  angleRad: number;
  floatX: number;
  floatY: number;
  floatDuration: number;
  floatDelay: number;
  floatRotate: number;
  accentVariant: 'teal' | 'blue';
}

export interface OrbitConfig {
  stageSize?: number;
  minRadius?: number;
  maxRadius?: number;
  edgePadding?: number;
  minPairDistance?: number;
}

export const MAX_ORBIT_WAVE_SIZE = 10;
export const DEFAULT_STAGE_SIZE = 324;
export const DEFAULT_MIN_RADIUS = 102;
export const DEFAULT_MAX_RADIUS = 136;

function seededRandom(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

/**
 * Splits any page's doctors list (e.g., 10, 20, 50, or arbitrary N) into
 * clean orbital waves of at most `waveSize` (default 10) so the stage never
 * overcrowds and animation performance stays effortlessly smooth.
 */
export function chunkIntoWaves<T>(items: T[], waveSize = MAX_ORBIT_WAVE_SIZE): T[][] {
  const safeSize = Math.max(1, Math.floor(waveSize));
  const waves: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    waves.push(items.slice(i, i + safeSize));
  }
  return waves;
}

/**
 * Generates deterministic, organically varied orbital positions around a central blob.
 * - Maintains generous clearance from the central blob (`minRadius >= 102px`).
 * - Varies radial distance intentionally (`102px–136px`) for an organic, non-uniform feel.
 * - Assigns slow, calm hover parameters (`5.4s–8.2s`, gentle amplitude) so avatars drift
 *   serenely in place without feeling jumpy.
 */
export function computeOrganicOrbitNodes(
  count: number,
  seedKey: number,
  config: OrbitConfig = {}
): OrbitNodeLayout[] {
  const stageSize = config.stageSize ?? DEFAULT_STAGE_SIZE;
  const center = stageSize / 2;
  const edgePadding = config.edgePadding ?? 24;
  const minRadius = config.minRadius ?? DEFAULT_MIN_RADIUS;
  const maxRadius = Math.min(config.maxRadius ?? DEFAULT_MAX_RADIUS, center - edgePadding);
  const minPairDistance = config.minPairDistance ?? 46;

  const rand = seededRandom(seedKey * 7919 + count * 104729);
  const nodes: OrbitNodeLayout[] = [];
  const radiusRange = Math.max(0, maxRadius - minRadius);

  // Rotate starting angle slightly per wave/page so consecutive waves feel fresh
  const waveAngleOffset = (rand() - 0.5) * 0.45;

  for (let i = 0; i < count; i++) {
    const baseAngle = (i / Math.max(1, count)) * Math.PI * 2 - Math.PI / 2 + waveAngleOffset;
    const bandBias = i % 2 === 0 ? 0.16 : 0.78;
    const radiusJitter = (rand() - 0.5) * 0.32;
    const normalizedR = Math.max(0, Math.min(1, bandBias + radiusJitter));
    let radius = minRadius + normalizedR * radiusRange;

    // Subtle angular wobble (±6.5 degrees) for organic asymmetry
    let angleRad = baseAngle + (rand() - 0.5) * 0.22;

    let x = center + Math.cos(angleRad) * radius;
    let y = center + Math.sin(angleRad) * radius;

    // Resolve close neighbors without violating minRadius or stage bounds
    for (let attempt = 0; attempt < 6; attempt++) {
      const tooClose = nodes.some((other) => Math.hypot(other.x - x, other.y - y) < minPairDistance);
      if (!tooClose) break;
      angleRad = baseAngle + (attempt % 2 === 0 ? 1 : -1) * 0.04;
      radius = Math.min(maxRadius, radius + 6);
      x = center + Math.cos(angleRad) * radius;
      y = center + Math.sin(angleRad) * radius;
    }

    // Clamp inside stage bounds while preserving minRadius clearance
    x = Math.max(edgePadding, Math.min(stageSize - edgePadding, x));
    y = Math.max(edgePadding, Math.min(stageSize - edgePadding, y));
    radius = Math.hypot(x - center, y - center);

    if (radius < minRadius && radius > 0) {
      const scale = minRadius / radius;
      x = center + (x - center) * scale;
      y = center + (y - center) * scale;
      radius = minRadius;
    }

    // Slow, gentle hover drift (calm buoyancy, not jumpy)
    const floatX = Number(((rand() > 0.5 ? 1 : -1) * (1.3 + rand() * 1.4)).toFixed(2));
    const floatY = Number(((rand() > 0.5 ? 1 : -1) * (2.2 + rand() * 1.8)).toFixed(2));
    const floatDuration = Number((5.4 + rand() * 2.8).toFixed(2));
    const floatDelay = Number((rand() * 1.6).toFixed(2));
    const floatRotate = Number(((rand() - 0.5) * 2.8).toFixed(2));

    nodes.push({
      index: i,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      radius: Number(radius.toFixed(2)),
      angleRad: Number(angleRad.toFixed(4)),
      floatX,
      floatY,
      floatDuration,
      floatDelay,
      floatRotate,
      accentVariant: i % 3 === 1 ? 'blue' : 'teal',
    });
  }

  return nodes;
}
