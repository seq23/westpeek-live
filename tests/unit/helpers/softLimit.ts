/**
 * Soft limits for the size or count of our OWN text (her rule no-petty-tests, 11 Dec 2026: "A count or size
 * of our own text never fails a build; at most it warns with 10%+ cushion. Hard limits only where an outside
 * system or she set the number.").
 *
 * These never throw and never fail a test. They print one `SOFT LIMIT` warning when a value is within 10% of
 * its limit or past it, so a drift is seen without a red build. Hard limits (an outside system's number, a
 * number she set, a clip the product applies, a safety pin, a "the scan saw something" minimum) stay plain
 * `expect` and never come through here. A converted check keeps a hard "present, not blank" assertion.
 *
 * Each returns true when it warned, so the helper's own test can prove the warning fires.
 */

const CUSHION = 0.1;

function warn(label: string, message: string): true {
  console.warn(`SOFT LIMIT ${label}: ${message} (a warning, never a failure: no-petty-tests)`);
  return true;
}

/** Warn when `value` is within 10% of `max` or past it. */
export function softMax(value: number, max: number, label: string): boolean {
  if (typeof value !== "number" || !Number.isFinite(value)) return warn(label, `could not be measured (${String(value)})`);
  if (value > max) return warn(label, `${value} is past the soft limit of ${max}`);
  if (value >= max * (1 - CUSHION)) return warn(label, `${value} is within 10% of the soft limit of ${max}`);
  return false;
}

/** Warn when `value` is within 10% of `min` or below it. */
export function softMin(value: number, min: number, label: string): boolean {
  if (typeof value !== "number" || !Number.isFinite(value)) return warn(label, `could not be measured (${String(value)})`);
  if (value < min) return warn(label, `${value} is below the soft floor of ${min}`);
  if (value <= min * (1 + CUSHION)) return warn(label, `${value} is within 10% of the soft floor of ${min}`);
  return false;
}
