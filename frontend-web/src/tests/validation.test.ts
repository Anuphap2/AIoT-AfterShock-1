import { hours, timeLabel } from '../lib/checkpoints';
import { describe, expect, it } from 'vitest';
import { formatClockMMSS, formatThaiDuration, formatWaitHoursThai } from '../lib/timeFormat';
import { SIMULATION_PRESETS, validateSimulationInputs } from '../lib/validation';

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

  it('accepts nine rounds with exact minute labels', () => {
    expect(hours.map(timeLabel)).toEqual(['1 นาที','3 นาที','5 นาที','15 นาที','30 นาที','1 ชม.','6 ชม.','12 ชม.','24 ชม.']);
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
});
