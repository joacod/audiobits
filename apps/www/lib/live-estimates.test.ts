import { expect, test } from "vitest";
import { liveEstimates } from "./live-estimates";

test("silence and sub-threshold output have no active span or spectrum", () => {
  const meter = liveEstimates(48000);
  meter.observe(
    new Float32Array(1024),
    new Float32Array(512).fill(-Infinity),
    1,
  );
  expect(meter.read()).toEqual({
    peakDb: null,
    clipping: false,
    durationMs: null,
    spectrum: null,
  });
  meter.observe(new Float32Array([0.0001]), new Float32Array([0]), 2);
  expect(meter.read().peakDb).toBeCloseTo(-80);
  expect(meter.read().durationMs).toBeNull();
  expect(meter.read().spectrum).toBeNull();
});

test("uses unscaled absolute peaks and audio time across overlapping windows", () => {
  const meter = liveEstimates(48000);
  const samples = new Float32Array(960);
  samples.fill(-0.5, 240, 720);
  const bins = new Float32Array(480).fill(-Infinity);
  bins[20] = -12;
  meter.observe(samples, bins, 1);
  meter.observe(samples, bins, 1.005);
  expect(meter.read().durationMs).toBeCloseTo(15);
  expect(meter.read().peakDb).toBeCloseTo(-6.02);
  expect(meter.read().clipping).toBe(false);
  expect(meter.read().spectrum?.centroid).toBeCloseTo(1000);
  samples[240] = -1;
  meter.observe(samples, bins, 1.01);
  expect(meter.read().clipping).toBe(true);
  samples[240] = 1.25;
  meter.observe(samples, bins, 1.015);
  meter.observe(samples.fill(0), bins, 1.5);
  expect(meter.read().peakDb).toBeCloseTo(1.94);
  expect(meter.read().durationMs).toBeCloseTo(25);
});

test("weights frequency bins by power and excludes exactly 300 Hz from presence", () => {
  const meter = liveEstimates(44100);
  const bins = new Float32Array(441).fill(-Infinity);
  bins[2] = -10;
  bins[6] = -10;
  bins[60] = -20;
  meter.observe(new Float32Array(882).fill(0.1), bins, 1);
  const spectrum = meter.read().spectrum!;
  expect(spectrum.centroid).toBeCloseTo((1000 + 3000 + 3000) / 21);
  expect(spectrum.above300).toBeCloseTo(1 / 21);
  spectrum.bands.forEach((value, i) =>
    expect(value).toBeCloseTo([10, 10, 1][i] / 21),
  );
});
