import { afterEach, describe, expect, it, vi } from "vitest";
import { softMax, softMin } from "./helpers/softLimit";

// no-petty-tests: a size or count of our own text warns, never fails. This proves the warning fires inside the
// 10% cushion and past the limit, stays quiet well inside it, never throws, and treats an unmeasurable value as
// a warning rather than a silent pass.
describe("soft limits warn, never fail", () => {
  afterEach(() => vi.restoreAllMocks());

  it("softMax: quiet well under, warns within 10% and past, never throws", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(softMax(89, 100, "t")).toBe(false);
    expect(warned).not.toHaveBeenCalled();
    expect(softMax(90, 100, "t")).toBe(true);
    expect(softMax(100, 100, "t")).toBe(true);
    expect(() => softMax(10_000, 100, "t")).not.toThrow();
    expect(softMax(101, 100, "t")).toBe(true);
    expect(warned.mock.calls.every(([line]) => String(line).startsWith("SOFT LIMIT t:"))).toBe(true);
  });

  it("softMin: quiet well over, warns within 10% and below, never throws", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(softMin(111, 100, "t")).toBe(false);
    expect(warned).not.toHaveBeenCalled();
    expect(softMin(110, 100, "t")).toBe(true);
    expect(softMin(100, 100, "t")).toBe(true);
    expect(() => softMin(0, 100, "t")).not.toThrow();
    expect(softMin(0, 100, "t")).toBe(true);
  });

  it("an unmeasurable value warns instead of passing quietly", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const bad of [Number.NaN, undefined, Number.POSITIVE_INFINITY] as unknown as number[]) {
      expect(softMax(bad, 100, "t")).toBe(true);
      expect(softMin(bad, 100, "t")).toBe(true);
    }
  });
});
