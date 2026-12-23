import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The site walk found controls with no accessible name: the sign-in and sign-up inputs sat beside a
 * <label> that was not tied to them, and the file and template inputs had no label at all. A screen
 * reader read "edit text" and a voice user could not say what to tap.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("every control has a name a person can hear", () => {
  it("the auth forms render each input through Field, which ties the label to the input by id", () => {
    const src = read("components/auth/AuthForms.tsx");
    expect(src).toMatch(/<label htmlFor=\{id\}/);
    expect(src).toMatch(/<input id=\{id\}/);
    // The only other inputs are hidden ones that carry no text.
    const raw = (src.match(/<input\b[^>]*>/g) || []).filter((t) => !/id=\{id\}/.test(t));
    expect(raw.every((t) => /type="hidden"/.test(t))).toBe(true);
    const ids = Array.from(src.matchAll(/<Field id="([^"]+)"/g)).map((m) => m[1]);
    expect(ids.length).toBeGreaterThanOrEqual(7);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each([
    ["components/assets/AssetUploader.tsx", "asset-file-input"],
    ["components/settings/HouseLogoUploader.tsx", "house-logo-file-input"],
    ["components/events/EventTemplateLibrary.tsx", "template-type"],
    ["components/events/EventTemplateLibrary.tsx", "template-duration"],
    ["components/events/EventTemplateLibrary.tsx", "template-format"],
  ])("%s: the control %s carries an aria-label", (file, testid) => {
    const src = read(file);
    const at = src.indexOf(`data-testid="${testid}"`);
    expect(at).toBeGreaterThan(0);
    const open = src.lastIndexOf("<", at);
    expect(src.slice(open, at)).toMatch(/aria-label="[^"]{3,}"/);
  });

  it("a closed <details> hides its content from layout, so a fixed menu panel inside it is not counted as on screen", () => {
    expect(read("app/globals.css")).toMatch(/details:not\(\[open\]\)\s*>\s*:not\(summary\)\s*\{\s*display:\s*none/);
  });
});
