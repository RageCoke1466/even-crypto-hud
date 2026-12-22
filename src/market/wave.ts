const TAU = Math.PI * 2;
const speed = 0.7;

export function wavePhase(ms: number, score: number): number {
  const hz = 0.17 + 1.12 * (score / 100) ** 1.5;
  return 1.8 + (ms / 1000) * hz * TAU * speed;
}

// Normalized vertical offset from the center line, with quiet ends.
export function waveHeight(position: number, score: number, phase: number, echo = false): number {
  const x = position - 0.5;
  const level = score / 100;
  const amplitude = (0.048 + 0.925 * level ** 1.12) * Math.cos(Math.PI * x) ** 1.64;
  const cycles = 3.25 + 6.5 * level ** 1.2;
  const a = TAU * x * cycles + 0.55 * Math.sin(12 * x + 0.53 * phase);
  if (echo) {
    return amplitude * 0.6 * (0.8 * Math.sin(a - phase + 1.42) + 0.2 * Math.sin(1.8 * a + 0.7 * phase));
  }
  const burst = 0.8 + 0.2 * Math.cos(17 * x + 0.61 * phase) * Math.cos(8 * x - 0.34 * phase);
  return amplitude * burst * (
    0.76 * Math.sin(a - phase) +
    0.18 * Math.sin(2.08 * a + 0.69 * phase) +
    0.06 * Math.sin(3.46 * a - 1.28 * phase)
  );
}
