// Accumulate power across overlapping, centered Hann windows. Include both
// edges of short transients and keep the working set independent of duration.
const size = 2048;
const windowGain = Float64Array.from(
  { length: size },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
);
function spectrum(data: Float32Array, bins: Float64Array) {
  const real = new Float64Array(size);
  const imag = new Float64Array(size);
  for (let start = -size / 2; start < data.length; start += size / 2) {
    imag.fill(0);
    for (let i = 0, j = 0; i < size; i++) {
      real[j] = (data[start + i] ?? 0) * windowGain[i];
      let bit = size / 2;
      while (j & bit) {
        j ^= bit;
        bit >>= 1;
      }
      j ^= bit;
    }
    // Radix-2 FFT with bit-reversed input.
    for (let half = 1; half < size; half *= 2) {
      for (let k = 0; k < half; k++) {
        const c = Math.cos((Math.PI * k) / half),
          s = -Math.sin((Math.PI * k) / half);
        for (let i = k; i < size; i += 2 * half) {
          const j = i + half;
          const x = c * real[j] - s * imag[j],
            y = c * imag[j] + s * real[j];
          real[j] = real[i] - x;
          imag[j] = imag[i] - y;
          real[i] += x;
          imag[i] += y;
        }
      }
    }
    for (let i = 0; i < bins.length; i++)
      bins[i] +=
        (real[i] ** 2 + imag[i] ** 2) * (i === 0 || i === size / 2 ? 1 : 2);
  }
}

// Approximate K-weighting in the frequency domain: a double high-pass
// pole at 38 Hz and a +4 dB high shelf near 1.68 kHz. No loudness gating.
function weight(hz: number) {
  const shelf = (hz / 1682) ** 4;
  return (
    ((hz ** 2 / (hz ** 2 + 38 ** 2)) ** 2 * (1 + 10 ** 0.4 * shelf)) /
    (1 + shelf)
  );
}

export function measureSignal(
  channels: Float32Array[],
  sampleRate: number,
  gateSeconds: number,
) {
  const frames = channels[0].length;
  let peak = 0,
    dc = 0,
    first = frames,
    last = -1,
    energy = 0;
  const bins = new Float64Array(size / 2 + 1);
  for (const data of channels) {
    let sum = 0;
    for (let i = 0; i < frames; i++) {
      const value = data[i],
        level = Math.abs(value);
      if (!Number.isFinite(value)) throw new Error("Nonfinite offline output");
      sum += value;
      energy += value * value;
      peak = Math.max(peak, level);
      if (level >= 0.001) {
        first = Math.min(first, i);
        last = Math.max(last, i);
      }
    }
    dc = Math.max(dc, Math.abs(sum / frames));
    spectrum(data, bins);
  }
  const total = bins.reduce((sum, p) => sum + p, 0);
  let low = 0,
    mid = 0,
    high = 0,
    above300 = 0,
    centroid = 0,
    weighted = 0,
    logSum = 0,
    variance = 0;
  const step = sampleRate / size;
  if (total) {
    for (const [i, power] of bins.entries()) {
      const hz = i * step;
      if (hz < 200) low += power;
      else if (hz < 2000) mid += power;
      else high += power;
      if (hz > 300) above300 += power;
      centroid += (hz * power) / total;
      weighted += (weight(hz) * power) / total;
      logSum += Math.log(power / (total / bins.length));
    }
    for (const [i, power] of bins.entries())
      variance += ((i * step - centroid) ** 2 * power) / total;
  }
  const active = last >= first;
  let attack = first;
  while (
    attack <= last &&
    !channels.some((data) => Math.abs(data[attack]) >= peak * 0.9)
  )
    attack++;
  const warnings: (
    "silence" | "clipping" | "dc-offset" | "low-headroom" | "window-limit"
  )[] = [];
  if (!active) warnings.push("silence");
  if (peak >= 1) warnings.push("clipping");
  else if (peak >= 10 ** (-6 / 20)) warnings.push("low-headroom");
  if (dc >= 0.001) warnings.push("dc-offset");
  return {
    peakDbfs: peak ? 20 * Math.log10(peak) : null,
    clipping: peak >= 1,
    dc,
    silence: !active,
    kWeightedEnergyProxy: (weighted * energy) / (channels.length * frames),
    spectrum: total
      ? {
          low: low / total,
          mid: mid / total,
          high: high / total,
          above300: above300 / total,
          centroidHz: centroid,
          spreadHz: Math.sqrt(variance),
          flatness: Math.min(1, Math.exp(logSum / bins.length)),
        }
      : null,
    onsetSeconds: active ? first / sampleRate : null,
    attackSeconds: active ? (attack - first) / sampleRate : null,
    activeSeconds: active ? (last - first + 1) / sampleRate : null,
    tailSeconds: active
      ? Math.max(0, (last + 1) / sampleRate - gateSeconds)
      : null,
    warnings,
  };
}
