// One accumulator per play. The analyser supplies overlapping mono windows.
// Use the audio clock for the span so repeated observations don't add time.
export function liveEstimates(sampleRate: number) {
  let peak = 0;
  let first = Infinity;
  let last = -Infinity;
  let low = 0;
  let mid = 0;
  let high = 0;
  let above = 0;
  let moment = 0;

  function observe(samples: Float32Array, binsDb: Float32Array, end: number) {
    const start = end - samples.length / sampleRate;
    let active = false;
    for (let i = 0; i < samples.length; i++) {
      const level = Math.abs(samples[i]);
      if (!Number.isFinite(level)) continue;
      peak = Math.max(peak, level);
      if (level < 0.001) continue; // -60 dBFS
      active = true;
      first = Math.min(first, start + i / sampleRate);
      last = Math.max(last, start + (i + 1) / sampleRate);
    }
    if (!active) return;
    const binHz = sampleRate / (2 * binsDb.length);
    for (let i = 0; i < binsDb.length; i++) {
      if (!Number.isFinite(binsDb[i])) continue;
      const power = 10 ** (binsDb[i] / 10);
      const hz = i * binHz;
      if (hz < 200) low += power;
      else if (hz < 2000) mid += power;
      else high += power;
      if (hz > 300) above += power;
      moment += hz * power;
    }
  }

  function read() {
    const total = low + mid + high;
    return {
      peakDb: peak ? 20 * Math.log10(peak) : null,
      clipping: peak >= 1,
      durationMs: last > first ? (last - first) * 1000 : null,
      spectrum: total
        ? {
            centroid: moment / total,
            bands: [low / total, mid / total, high / total],
            above300: above / total,
          }
        : null,
    };
  }
  return { observe, read };
}
