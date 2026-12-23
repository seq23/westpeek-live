import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The My camera show test of 22 Dec 2026 found the attendee stage unstyled: the host camera was a
 * 240x180 box in a corner. @livekit/components-react ships no CSS; the LiveKit docs
 * (https://docs.livekit.io/reference/components/react/installation.md) say to install
 * @livekit/components-styles next to it and import it. Any file that draws a LiveKit UI part must import it.
 */
const UI_PARTS = /\b(ControlBar|ParticipantTile|VideoTrack|VideoConference|GridLayout|FocusLayout|TrackToggle)\b/;

function sources(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.(tsx|ts)$/.test(name)) out.push(path);
  }
  return out;
}

describe("LiveKit UI is always styled", () => {
  const files = [...sources("components"), ...sources("app")].filter((file) => {
    const text = readFileSync(file, "utf8");
    return text.includes("@livekit/components-react") && UI_PARTS.test(text);
  });

  it("finds the files that draw LiveKit UI (an empty list would prove nothing)", () => {
    expect(files.length).toBeGreaterThanOrEqual(3);
  });

  it.each(files)("%s imports the LiveKit stylesheet", (file) => {
    expect(readFileSync(file, "utf8")).toMatch(/import\s+["']@livekit\/components-styles["']/);
  });

  it("declares the styles package as a dependency", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    expect(pkg.dependencies["@livekit/components-styles"]).toBeTruthy();
  });
});
