import { expect, test } from "vitest";
import { measureSignal } from "./signal";

test("silence, per-channel DC, over-range peaks and nonfinite samples", () => {
  const left = new Float32Array(4800),
    right = left.slice();
  const read = () => measureSignal([left, right], 48000, 0.08);
  expect(read()).toMatchObject({
    peakDbfs: null,
    spectrum: null,
    attackSeconds: null,
    activeSeconds: null,
    tailSeconds: null,
    kWeightedEnergyProxy: 0,
    warnings: ["silence"],
  });
  right.fill(1.25);
  left.fill(-1.25);
  expect(read()).toMatchObject({
    dc: 1.25,
    clipping: true,
    warnings: ["clipping", "dc-offset"],
  });
  expect(read().peakDbfs).toBeCloseTo(1.94);
  right[0] = NaN;
  expect(read).toThrow(/Nonfinite/);
});

test("frequency balance, spectral shape, K-weighting and threshold timing", () => {
  function tone(hz: number) {
    const data = Float32Array.from({ length: 48000 }, (_, i) =>
      i >= 4800 && i < 43200
        ? Math.sin((2 * Math.PI * hz * i) / 48000) * 0.5
        : 0,
    );
    return measureSignal([data], 48000, 0.8);
  }
  const bass = tone(100),
    mid = tone(1000),
    high = tone(5000);
  expect(bass.spectrum!.low).toBeGreaterThan(0.99);
  expect(bass.spectrum!.above300).toBeLessThan(0.01);
  expect(mid.spectrum!.mid).toBeGreaterThan(0.99);
  expect(mid.spectrum!.above300).toBeGreaterThan(0.99);
  expect(high.spectrum!.high).toBeGreaterThan(0.99);
  expect(mid.spectrum!.centroidHz).toBeCloseTo(1000, 0);
  expect(mid.spectrum!.spreadHz).toBeLessThan(100);
  expect(mid.spectrum!.flatness).toBeLessThan(0.01);
  expect(high.kWeightedEnergyProxy).toBeGreaterThan(mid.kWeightedEnergyProxy);
  expect(mid.kWeightedEnergyProxy).toBeGreaterThan(bass.kWeightedEnergyProxy);
  expect(mid.onsetSeconds).toBeCloseTo(0.1, 4);
  expect(mid.activeSeconds).toBeCloseTo(0.8, 4);
  expect(mid.tailSeconds).toBeCloseTo(0.1, 4);
});
