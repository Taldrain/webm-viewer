// Wall size, set by ?rows=6&cols=8 and the steppers on /vr.

export const ROWS = { min: 1, max: 8, fallback: 6 };
export const COLS = { min: 1, max: 24, fallback: 8 };

export type Bounds = typeof ROWS;

export function clampSize(value: string | null, bounds: Bounds): number {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isNaN(n)
    ? bounds.fallback
    : Math.min(bounds.max, Math.max(bounds.min, n));
}
