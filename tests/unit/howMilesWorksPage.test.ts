import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import HowMilesWorksPage, { metadata } from "@/app/how-miles-works/page";
import { MILES_BUTTONS, MILES_STANDING_LINE } from "@/services/miles/voice";

/** The page's claims, rendered: what a person reads must match what the code does. */
const read = () =>
  renderToStaticMarkup(createElement(HowMilesWorksPage))
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&rsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;|&quot;/g, '"')
    .replace(/\s+/g, " ");

afterEach(() => vi.unstubAllEnvs());

describe("How Miles works", () => {
  it("is unlisted: asks search engines to stay out and is not in the sitemap", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(readFileSync(new URL("../../public/sitemap.xml", import.meta.url), "utf8")).not.toContain("how-miles-works");
  });

  it("names every button the code has, and the limit on what Miles can agree to", () => {
    const text = read();
    for (const { label } of MILES_BUTTONS) expect(text).toContain(label);
    expect(text).toContain(MILES_STANDING_LINE);
  });

  it("never offers typed questions to real guests", () => {
    expect(read()).toContain("Not open to guests yet. We are testing it on test events only.");
  });

  it("says whether Google is on from the key itself", () => {
    vi.stubEnv("MILES_GEMINI_API_KEY", "");
    expect(read()).toContain("It is switched off today.");
    vi.stubEnv("MILES_GEMINI_API_KEY", "test-not-a-key");
    const on = read();
    expect(on).toContain("Google's free AI is the backup.");
    expect(on).not.toContain("switched off today");
    expect(on).toContain("Google may keep that text");
  });

  it("states no price, claims no unsent email or alert, and uses no em dash", () => {
    const text = read();
    expect(text.match(/\$\d[\d,.]*/g)).toEqual(["$0."]);
    expect(text).not.toMatch(/—|reminder email|morning report|phone alert/i);
  });
});
