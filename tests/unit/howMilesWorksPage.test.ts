import { describe, expect, it } from "vitest";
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

  // Typed questions are test-only, and nobody asked: the section returns when typed chat opens to guests.
  it("says nothing about typed questions", () => {
    expect(read()).not.toMatch(/typ(e|ed|ing)\b|test events?|Google|Cloudflare|free AI|switched off/i);
  });

  it("states no dollar figure, claims no unsent email or alert, and uses no em dash", () => {
    const text = read();
    expect(text).not.toContain("$");
    expect(text).not.toMatch(/—|reminder email|morning report|phone alert/i);
  });
});
