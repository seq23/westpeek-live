import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// useLiveKitRoom connects again whenever onError changes identity, which replaces a reconnect under
// way with a single try: https://github.com/livekit/components-js/blob/main/packages/react/src/hooks/useLiveKitRoom.ts
const sources = readdirSync("components", { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => ({ file, text: readFileSync(join("components", file), "utf8") }))
  .filter(({ text }) => text.includes("<LiveKitRoom ") || text.includes("<LiveKitRoom\n"));

describe("LiveKit rooms", () => {
  it("are found", () => {
    expect(sources.length).toBeGreaterThanOrEqual(3);
  });

  it("never get an onError written inline", () => {
    const inline = sources.filter(({ text }) => /onError=\{\s*(\(|async\b|function\b|[A-Za-z_]+\s*=>)/.test(text));
    expect(inline.map(({ file }) => file)).toEqual([]);
  });
});
