export function percentiles(values: number[]) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return (percent: number) => {
    if (!sorted.length) return null;
    const rank = (sorted.length - 1) * (percent / 100);
    const low = Math.floor(rank);
    const a = sorted[low] as number;
    const b = sorted[Math.ceil(rank)] as number;
    return a + (b - a) * (rank - low);
  };
}

export function latency(values: number[]) {
  const samples = values.filter(
    (value) => value >= 0 && Number.isFinite(value),
  );
  const p = percentiles(samples);
  return { n: samples.length, p50: p(50), p90: p(90), p99: p(99), max: p(100) };
}

export function rms(values: number[]) {
  if (!values.length) return null;
  const sum = values.reduce((total, value) => total + value ** 2, 0);
  return Math.sqrt(sum / values.length);
}

export function percentage(count: number, total: number) {
  return total ? (100 * count) / total : null;
}

export function fps(times: number[]) {
  const span = (times.at(-1) ?? 0) - (times[0] ?? 0);
  return span > 0 ? (1000 * (times.length - 1)) / span : null;
}
