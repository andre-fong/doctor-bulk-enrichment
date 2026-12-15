import { describe, expect, it } from 'vitest';
import {
  chunkIntoWaves,
  computeOrganicOrbitNodes,
  DEFAULT_MIN_RADIUS,
  DEFAULT_STAGE_SIZE,
  MAX_ORBIT_WAVE_SIZE,
} from '../../src/entrypoints/sidepanel/utils/orbitLayout';
import {
  absorbActiveWaves,
  advanceWaveForScannedDoctor,
  computeWaveCapacity,
  formatDoctorDisplayName,
  getDoctorInitials,
  type ActiveOrbitWave,
} from '../../src/entrypoints/sidepanel/utils/waveState';

describe('orbitLayout', () => {
  it('enforces minRadius clearance, non-uniform spread, and slow calm hover', () => {
    const nodes = computeOrganicOrbitNodes(10, 1);
    expect(nodes).toHaveLength(10);

    const radii = nodes.map((n) => n.radius);
    const minR = Math.min(...radii);
    const maxR = Math.max(...radii);

    expect(minR).toBeGreaterThanOrEqual(DEFAULT_MIN_RADIUS - 0.5);
    expect(maxR - minR).toBeGreaterThanOrEqual(20);

    for (const node of nodes) {
      expect(node.x).toBeGreaterThanOrEqual(22);
      expect(node.x).toBeLessThanOrEqual(DEFAULT_STAGE_SIZE - 22);
      expect(node.y).toBeGreaterThanOrEqual(22);
      expect(node.y).toBeLessThanOrEqual(DEFAULT_STAGE_SIZE - 22);
      expect(node.floatDuration).toBeGreaterThanOrEqual(5.2);
      expect(Math.abs(node.floatY)).toBeLessThanOrEqual(4.2);
      expect(Math.abs(node.floatX)).toBeLessThanOrEqual(3.0);
    }

    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const dist = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
        expect(dist).toBeGreaterThanOrEqual(44);
      }
    }
  });

  it('cleanly chunks 10, 20, 50, and uneven doctor page counts', () => {
    const makeItems = (n: number) => Array.from({ length: n }, (_, i) => i);
    expect(chunkIntoWaves(makeItems(10)).map((w) => w.length)).toEqual([10]);
    expect(chunkIntoWaves(makeItems(20)).map((w) => w.length)).toEqual([10, 10]);
    expect(chunkIntoWaves(makeItems(50)).map((w) => w.length)).toEqual([10, 10, 10, 10, 10]);
    expect(chunkIntoWaves(makeItems(23), MAX_ORBIT_WAVE_SIZE).map((w) => w.length)).toEqual([
      10,
      10,
      3,
    ]);
  });

  it('is deterministic per seed and varies across waves/pages', () => {
    const wave1A = computeOrganicOrbitNodes(10, 101);
    const wave1B = computeOrganicOrbitNodes(10, 101);
    const wave2 = computeOrganicOrbitNodes(10, 102);

    expect(wave1A).toEqual(wave1B);
    expect(wave1A).not.toEqual(wave2);
  });
});

describe('waveState', () => {
  it('derives clean initials while stripping titles and preserving diacritics', () => {
    expect(getDoctorInitials('Dr. Alice Chen')).toBe('AC');
    expect(getDoctorInitials('Dr. Jürgen Müller, MD')).toBe('JM');
    expect(getDoctorInitials('Dr. Åsa Åström')).toBe('ÅÅ');
    expect(getDoctorInitials('Madonna')).toBe('MA');
    expect(getDoctorInitials('')).toBe('DR');
  });

  it('formats long or noisy doctor display names cleanly and computes stable wave capacity', () => {
    expect(formatDoctorDisplayName('Dr. Alice Chen | Cardiology Chief', 'doctor #1')).toBe(
      'Dr. Alice Chen'
    );
    expect(
      formatDoctorDisplayName('Dr. Marcus Reid, MD, FRCPC - Chief of Surgery', 'doctor #2')
    ).toBe('Dr. Marcus Reid');
    expect(formatDoctorDisplayName('Smith, Jane', 'doctor #3')).toBe('Smith, Jane');
    expect(formatDoctorDisplayName('View Profile', 'doctor #4')).toBe('doctor #4');
    expect(
      formatDoctorDisplayName(
        'Dr. Alexandra Maximiliano-Kowalski-Montgomery',
        'doctor #5',
        26
      ).length
    ).toBeLessThanOrEqual(26);

    expect(computeWaveCapacity(0, 23, 1)).toBe(10);
    expect(computeWaveCapacity(2, 23, 1)).toBe(3);
    expect(computeWaveCapacity(0, 0, 1)).toBe(10);
  });

  it('transitions from doctor 10 to 11 with zero pause, stable capacity, and concurrent absorption', () => {
    const pageTotal = 23;
    let waves: ActiveOrbitWave[] = [];

    for (let i = 0; i < 10; i++) {
      const res = advanceWaveForScannedDoctor(
        waves,
        { id: `doc-${i}`, name: `Dr. Test ${i}`, initials: `T${i}` },
        i,
        pageTotal,
        1
      );
      waves = res.nextWaves;
      expect(res.absorbingWaveId).toBeNull();
      expect(waves[0]?.capacity).toBe(10);
    }

    expect(waves).toHaveLength(1);
    expect(waves[0].visibleCount).toBe(10);
    expect(waves[0].absorbing).toBe(false);

    // Doctor #11 arrives on the very next event with zero pause: wave 0 absorbs while wave 1 starts!
    const step11 = advanceWaveForScannedDoctor(
      waves,
      { id: 'doc-10', name: 'Dr. Test 10', initials: 'T0' },
      10,
      pageTotal,
      1
    );
    expect(step11.absorbingWaveId).toBe('p1-w0');
    expect(step11.nextWaves).toHaveLength(2);
    expect(step11.nextWaves[0].waveId).toBe('p1-w0');
    expect(step11.nextWaves[0].absorbing).toBe(true);
    expect(step11.nextWaves[1].waveId).toBe('p1-w1');
    expect(step11.nextWaves[1].absorbing).toBe(false);
    expect(step11.nextWaves[1].visibleCount).toBe(1);
    expect(step11.nextWaves[1].capacity).toBe(10);

    // Final partial wave of 3 on a 23-doctor page has stable capacity 3
    let wave2State = step11.nextWaves;
    for (let i = 11; i < 21; i++) {
      wave2State = advanceWaveForScannedDoctor(
        wave2State,
        { id: `doc-${i}`, name: `Dr. Test ${i}`, initials: 'DT' },
        i,
        pageTotal,
        1
      ).nextWaves;
    }
    const finalWave = wave2State.find((w) => w.waveId === 'p1-w2');
    expect(finalWave).toBeDefined();
    expect(finalWave?.capacity).toBe(3);

    const absorbed = absorbActiveWaves(wave2State);
    expect(absorbed.absorbedWaveIds).toEqual(['p1-w2']);
    expect(absorbed.nextWaves.every((w) => w.absorbing)).toBe(true);
  });
});
