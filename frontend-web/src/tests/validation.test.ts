import { describe, expect, it } from 'vitest';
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
});
