import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Two more things the site walk found, pinned where they were fixed. */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("the email composer fits a 320 px screen in WebKit", () => {
  // WebKit sizes a <select> in a grid cell to its longest option ("No event — people across events"),
  // which made the whole page 660 px wide at 390 px. The cell and the select must be allowed to shrink.
  const src = read("components/email/EmailComposer.tsx");
  it("every select can shrink to its cell", () => {
    const selects = src.match(/<select\b[^>]*>/g) || [];
    expect(selects.length).toBeGreaterThanOrEqual(3);
    for (const tag of selects) expect(tag).toMatch(/className="[^"]*\bw-full\b[^"]*\bmin-w-0\b/);
  });
  it("every label that holds one is a shrinkable grid cell", () => {
    const labels = src.match(/<label className="grid[^"]*"/g) || [];
    expect(labels.length).toBeGreaterThanOrEqual(3);
    for (const tag of labels) expect(tag).toMatch(/\bmin-w-0\b/);
  });
});

describe("the chat sheet that takes a phone's screen", () => {
  it("closes on Escape as well as on its Close button, and lets go of the key listener", () => {
    const src = read("components/venue/StageChatSheet.tsx");
    expect(src).toMatch(/e\.key === "Escape"\) setOpen\(false\)/);
    expect(src).toMatch(/addEventListener\("keydown", onKey\)/);
    expect(src).toMatch(/removeEventListener\("keydown", onKey\)/);
  });
});
