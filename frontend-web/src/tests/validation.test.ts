import { generateSyntheticAftershocks } from '../lib/aftershockSim';
import { hours, timeLabel } from '../lib/checkpoints';
import { describeAftershockChance, describeMagnitude, describeShaking, formatRelativeThaiTime } from '../lib/humanize';
import { describe, expect, it } from 'vitest';
import { formatClockMMSS, formatThaiDuration, formatWaitHoursThai } from '../lib/timeFormat';
import { SIMULATION_PRESETS, simulationPayload, validateSimulationInputs } from '../lib/validation';

describe('Simulation Form Input Validation', () => {
  it('accepts all built-in ASEAN presets with Bangkok coordinates', () => {
    for (const preset of SIMULATION_PRESETS) {
      const res = validateSimulationInputs(preset.values, 13.7563, 100.5018);
      expect(res.valid, preset.key).toBe(true);
      expect(res.errors).toHaveLength(0);
    }
  });

  it('rejects out-of-range coordinates, negative depth, and Vp <= Vs', () => {
    const base = SIMULATION_PRESETS[0].values;
    const bad = validateSimulationInputs(
      { ...base, depth: -5, vpKmPerSec: 3.0, vsKmPerSec: 3.5, lat: 99 },
      13.75,
      200
    );
    expect(bad.valid).toBe(false);
    expect(bad.errors.length).toBeGreaterThanOrEqual(4);
  });

  it('sends wave speeds only when the user changed them', () => {
    for (const { values } of SIMULATION_PRESETS) expect(simulationPayload(values)).not.toHaveProperty('vsKmPerSec');
    expect(simulationPayload({ ...SIMULATION_PRESETS[0].values, vsKmPerSec: 3.2 })).toMatchObject({ vpKmPerSec: 6, vsKmPerSec: 3.2 });
  });

  it('accepts nine rounds with exact minute labels', () => {
    expect(hours.map((hour) => timeLabel(hour))).toEqual(['1 นาที','3 นาที','5 นาที','15 นาที','30 นาที','1 ชม.','6 ชม.','12 ชม.','24 ชม.']);
    for (const observationHours of hours) {
      expect(validateSimulationInputs({ ...SIMULATION_PRESETS[0].values, observationHours }, 13, 100).valid).toBe(true);
    }
  });

  it('formats wave arrival durations in Thai minutes/seconds and Omori waiting times cleanly', () => {
    expect(formatThaiDuration(45.2)).toBe('45.2 วินาที');
    expect(formatThaiDuration(287)).toBe('4 นาที 47 วินาที');
    expect(formatClockMMSS(287)).toBe('04:47');
    expect(formatWaitHoursThai(0.5)).toBe('~30 นาที');
    expect(formatWaitHoursThai(4.2)).toBe('~4.2 ชั่วโมง');
    expect(formatWaitHoursThai(null)).toContain('< 50%');
  });

  it('translates shaking, magnitude, aftershock risk, and relative times into plain Thai', () => {
    expect(describeShaking(1.5).tone).toBe('safe');
    expect(describeShaking(3.2).tone).toBe('watch');
    expect(describeShaking(4.4).tone).toBe('alert');
    expect(describeShaking(5.8).tone).toBe('critical');
    expect(describeMagnitude(6.5)).toBe('รุนแรง');
    expect(describeAftershockChance(0.6, 'ELEVATED').tone).toBe('alert');
    expect(describeAftershockChance(0.08, 'WATCH').tone).toBe('watch');
    expect(describeAftershockChance(0.02, 'MONITOR').tone).toBe('safe');
    const now = Date.UTC(2026, 11, 18, 12, 0, 0);
    expect(formatRelativeThaiTime(now - 30_000, now)).toBe('เมื่อสักครู่');
    expect(formatRelativeThaiTime(now - 12 * 60_000, now)).toBe('12 นาทีที่แล้ว');
    expect(formatRelativeThaiTime(now - 3 * 3_600_000, now)).toBe('3 ชม. ที่แล้ว');
  });

  it('generates reproducible synthetic aftershocks sorted in time inside the aftershock zone', () => {
    const seq = generateSyntheticAftershocks({
      mainLat: 19.75,
      mainLon: 99.72,
      mainMag: 6.3,
      aftershockZoneKm: 35,
      expectedCount24hM4: 2.5,
      userLat: 13.7563,
      userLon: 100.5018,
      seed: 42,
    });
    expect(seq.length).toBeGreaterThanOrEqual(4);
    expect(seq.length).toBeLessThanOrEqual(18);
    for (let i = 0; i < seq.length; i++) {
      expect(seq[i].hoursAfterMainshock).toBeGreaterThan(0);
      expect(seq[i].hoursAfterMainshock).toBeLessThanOrEqual(48);
      expect(seq[i].mag).toBeGreaterThanOrEqual(3.5);
      expect(seq[i].mag).toBeLessThanOrEqual(6.0);
      expect(seq[i].distFromMainKm).toBeLessThanOrEqual(35.1);
      if (i > 0) {
        expect(seq[i].hoursAfterMainshock).toBeGreaterThanOrEqual(seq[i - 1].hoursAfterMainshock);
      }
    }
  });
});
