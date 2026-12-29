import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import GuidesHubPage, { metadata as hubMetadata } from "@/app/guides/page";
import { metadata as homeMetadata } from "@/app/page";
import GuidePage, { generateMetadata } from "@/app/guides/[slug]/page";
import { GUIDES, HUB_GROUPS } from "@/lib/guides/content";
import { guideJsonLd } from "@/lib/guides/jsonLd";

/** The /guides pages are what search engines and buyers read, so the lists that name them must agree. */
const read = (file: string) => readFileSync(path.resolve(__dirname, "../..", file), "utf8");
const slugs = GUIDES.map((g) => g.slug);
const urls = ["https://westpeek.live/guides", ...slugs.map((s) => `https://westpeek.live/guides/${s}`)];
const params = (slug: string) => ({ params: Promise.resolve({ slug }) });
const content = read("lib/guides/content.ts");

describe("planning guides", () => {
  it("has the 13 moved guides, each in exactly one hub group", () => {
    expect(slugs).toHaveLength(13);
    expect(new Set(slugs).size).toBe(13);
    expect(HUB_GROUPS.flatMap((g) => g.slugs).sort()).toEqual([...slugs].sort());
  });

  it("lists exactly the hub and the guides in the sitemap", () => {
    const locs = Array.from(read("public/sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
    expect(locs.filter((u) => u.includes("/guides")).sort()).toEqual([...urls].sort());
  });

  it("lists exactly the hub and the guides in llms.txt, under each guide's own title", () => {
    const text = read("public/llms.txt");
    const listed = Array.from(text.matchAll(/\]\((https:\/\/westpeek\.live\/guides[^)]*)\)/g)).map((m) => m[1]);
    expect(listed.sort()).toEqual([...urls].sort());
    for (const g of GUIDES) expect(text).toContain(`[${g.title}](https://westpeek.live/guides/${g.slug})`);
  });

  it("gives every page its own title, description and a canonical on this host", async () => {
    expect(hubMetadata.alternates?.canonical).toBe("https://westpeek.live/guides");
    const all = await Promise.all(slugs.map((s) => generateMetadata(params(s))));
    all.forEach((meta, i) => expect(meta.alternates?.canonical).toBe(`https://westpeek.live/guides/${slugs[i]}`));
    expect(new Set(all.map((m) => m.title)).size).toBe(13);
    expect(new Set(all.map((m) => m.description)).size).toBe(13);
  });

  it("renders the hub with a link to every guide", () => {
    const html = renderToStaticMarkup(createElement(GuidesHubPage));
    for (const slug of slugs) expect(html).toContain(`href="/guides/${slug}"`);
    expect(html).toContain('href="/request-event"');
    expect(html).toContain('href="/privacy"');
  });

  it("renders each guide with one heading, a way to ask, and no link to a page that is not there", async () => {
    for (const guide of GUIDES) {
      const html = renderToStaticMarkup(await GuidePage(params(guide.slug)));
      expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
      expect(html).toContain('href="/request-event"');
      expect(html).toContain('href="/privacy"');
      expect(html.includes("run-of-show-template.csv")).toBe(
        guide.slug === "run-of-show" || JSON.stringify(guide.body).includes("run-of-show-template.csv"),
      );
      for (const [, href] of Array.from(html.matchAll(/href="(\/guides[^"]*)"/g))) {
        if (href.endsWith(".csv")) expect(existsSync(path.resolve(__dirname, "../../public", `.${href}`)), href).toBe(true);
        else expect(urls, `${guide.slug} -> ${href}`).toContain(`https://westpeek.live${href}`);
      }
      for (const slug of guide.related) expect(slugs, `${guide.slug} related`).toContain(slug);
    }
  });

  it("preserves buyer intent redirected from the old comparison pages with primary source links", async () => {
    const platform = renderToStaticMarkup(await GuidePage(params("how-to-choose-a-virtual-event-platform")));
    expect(platform).toContain("Hopin alternatives");
    expect(platform).toContain("RingCentral Events");
    expect(platform).toContain('href="https://www.ringcentral.com/pricing/events"');
    const backup = renderToStaticMarkup(await GuidePage(params("virtual-event-rehearsal-and-backup")));
    expect(backup).toContain("StreamYard");
    expect(backup).toContain("LiveKit");
    expect(backup).toContain('href="https://streamyard.com/"');
    expect(backup).toContain('href="https://docs.livekit.io/intro/basics/"');
  });

  it("describes the public product and its managed production service in homepage metadata", () => {
    expect(homeMetadata.title).toContain("Virtual and Hybrid Event Production Platform");
    expect(homeMetadata.description).toContain("managed virtual and hybrid events");
    expect(homeMetadata.alternates.canonical).toBe("https://westpeek.live/");
  });

  it("offers the run of show template on its own page", async () => {
    const html = renderToStaticMarkup(await GuidePage(params("run-of-show")));
    expect(html).toContain('href="/guides/downloads/run-of-show-template.csv" download=""');
    expect(read("public/guides/downloads/run-of-show-template.csv").split("\n")[0]).toContain("Fallback if it fails");
  });

  it("answers an unknown guide with not-found", async () => {
    await expect(GuidePage(params("no-such-guide"))).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
    expect(await generateMetadata(params("no-such-guide"))).toEqual({});
  });

  /** Every word a visitor or crawler gets: the rendered pages (shared parts included), the metadata and llms.txt. */
  const visible = async () => {
    const pages: [string, string][] = [["hub", renderToStaticMarkup(createElement(GuidesHubPage))]];
    for (const slug of slugs) pages.push([slug, renderToStaticMarkup(await GuidePage(params(slug)))]);
    const meta = await Promise.all(slugs.map((s) => generateMetadata(params(s))));
    pages.push(["metadata", JSON.stringify([hubMetadata, ...meta])], ["llms.txt", read("public/llms.txt")]);
    return pages.map(([name, html]) => [name, html.replace(/<[^>]*>/g, " ")] as const);
  };

  it("states no price that the pricing page does not publish", async () => {
    const published = new Set(read("app/pricing/page.tsx").match(/\$[\d,]*\d/g));
    expect(published.size).toBeGreaterThan(0);
    for (const [name, text] of await visible()) {
      for (const price of text.match(/\$[\d,]*\d/g) ?? []) expect(published, `${name} ${price}`).toContain(price);
    }
  });

  it("carries none of the unconfirmed claims left behind on the old pages", async () => {
    const unconfirmed = [
      /\b400\b/,
      /since 20\d\d/i,
      /from our own shows/i,
      /\brecheck/i,
      /\bfounder\b/i,
      /checked (january|december) 20\d\d/i,
      /technical director and host at minimum/i,
    ];
    for (const [name, text] of await visible()) for (const claim of unconfirmed) expect(text, name).not.toMatch(claim);
    expect(content).not.toMatch(/@|mailto:/);
  });

  it("names the company as publisher, claims no date, and cannot close its own script tag", () => {
    const json = guideJsonLd({ ...GUIDES[0], h1: "</script><b>?" });
    expect(json).not.toContain("<");
    const [article, crumbs] = JSON.parse(json);
    expect(article.author).toEqual({ "@type": "Organization", name: "West Peek Productions", url: "https://westpeek.live" });
    expect(article.publisher).toEqual(article.author);
    expect(article.datePublished).toBeUndefined();
    expect(article.dateModified).toBeUndefined();
    expect(crumbs.itemListElement).toHaveLength(3);
  });
});
