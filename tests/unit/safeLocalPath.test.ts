import { describe, expect, it } from "vitest";
import { safeLocalPath } from "@/lib/security/safeLocalPath";
import { safeAccessRedirectTarget } from "@/lib/auth/accessGateResponse";

/**
 * Open redirect (#153 review finding): a `next` / `returnTo` that starts with "/" is not always on
 * this site. Browsers read "\" as "/", drop tabs and line breaks, and decode what we leave encoded.
 */
const FALLBACK = "/app";
const LEAVES_THE_SITE = [
  "//evil.com",
  "///evil.com",
  "/\\evil.com",
  "/\\/evil.com",
  "\\\\evil.com",
  "/%5Cevil.com",
  "/%5cevil.com",
  "/%2F/evil.com",
  "/%2f%2fevil.com",
  "/%252F%252Fevil.com",
  "/%255Cevil.com",
  "/\tevil.com",
  "/\n/evil.com",
  "/\r/evil.com",
  "/%09/evil.com",
  "/%0a/evil.com",
  "/ /evil.com",
  "https://evil.com",
  "http://evil.com/app",
  "javascript:alert(1)",
  "evil.com",
  "app/owner",
  "/%E0%A4%A",
  "",
  "   ",
];

describe("safeLocalPath", () => {
  it.each(LEAVES_THE_SITE)("sends %j to the fallback", (value) => {
    expect(safeLocalPath(value, FALLBACK)).toBe(FALLBACK);
  });

  it.each(["/app/owner", "/app/events/abc/access?tab=links#codes", "/production-access/crew?event=ab&code=x-y", "/venue/e1/lobby", "/a%20b", "/"])("keeps the same-site path %s", (value) => {
    expect(safeLocalPath(value, FALLBACK)).toBe(value);
  });

  it("is never fooled by undefined, null or a non-string", () => {
    expect(safeLocalPath(undefined, FALLBACK)).toBe(FALLBACK);
    expect(safeLocalPath(null, FALLBACK)).toBe(FALLBACK);
    expect(safeLocalPath(42 as unknown as string, FALLBACK)).toBe(FALLBACK);
  });

  it("refuses a value that is absurdly long", () => {
    expect(safeLocalPath(`/${"a".repeat(3000)}`, FALLBACK)).toBe(FALLBACK);
  });

  it("is the one check the access gates use (route redirect helper)", () => {
    for (const value of LEAVES_THE_SITE) expect(safeAccessRedirectTarget(value, FALLBACK)).toBe(FALLBACK);
    expect(safeAccessRedirectTarget("/app/owner", FALLBACK)).toBe("/app/owner");
    expect(safeAccessRedirectTarget(undefined, "/app/x")).toBe("/app/x");
  });
});
