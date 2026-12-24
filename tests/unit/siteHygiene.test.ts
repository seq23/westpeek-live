import { describe, expect, it } from "vitest";
import { applySiteHygiene, canonicalFor, httpsRedirectTarget, isNoindexPath } from "@/lib/edge/siteHygiene";

describe("site hygiene at the edge (site sweep 24 Dec 2026)", () => {
  it("sends plain http on the public host to https, and leaves https, previews and localhost alone", () => {
    expect(httpsRedirectTarget(new URL("http://westpeek.live/pricing?x=1"))).toBe("https://westpeek.live/pricing?x=1");
    expect(httpsRedirectTarget(new URL("http://www.westpeek.live/"))).toBe("https://www.westpeek.live/");
    expect(httpsRedirectTarget(new URL("https://westpeek.live/"))).toBeNull();
    expect(httpsRedirectTarget(new URL("http://localhost:3000/"))).toBeNull();
    expect(httpsRedirectTarget(new URL("http://west-peek-live.example.workers.dev/"))).toBeNull();
  });

  it("names each page's own https URL as canonical, without query or trailing slash", () => {
    expect(canonicalFor(new URL("https://westpeek.live/"))).toBe("https://westpeek.live/");
    expect(canonicalFor(new URL("https://www.westpeek.live/how-it-works/crew/?utm_source=x"))).toBe("https://westpeek.live/how-it-works/crew");
  });

  it("keeps sign-in and venue rooms out of search, and public pages in", () => {
    expect(isNoindexPath("/production-access")).toBe(true);
    expect(isNoindexPath("/venue/demo/lobby")).toBe(true);
    expect(isNoindexPath("/how-it-works/crew")).toBe(false);
    expect(isNoindexPath("/")).toBe(false);
  });

  it("puts the noindex header on a venue page and nothing on a public page", () => {
    const html = () => new Response("<html><head></head></html>", { headers: { "content-type": "text/html; charset=utf-8" } });
    expect(applySiteHygiene(html(), new URL("https://westpeek.live/venue/demo/lobby")).headers.get("x-robots-tag")).toBe("noindex");
    expect(applySiteHygiene(html(), new URL("https://westpeek.live/pricing")).headers.get("x-robots-tag")).toBeNull();
  });

  it("never touches JSON, errors or other hosts", () => {
    const json = new Response("{}", { headers: { "content-type": "application/json" } });
    expect(applySiteHygiene(json, new URL("https://westpeek.live/venue/x"))).toBe(json);
    const err = new Response("x", { status: 404, headers: { "content-type": "text/html" } });
    expect(applySiteHygiene(err, new URL("https://westpeek.live/venue/x"))).toBe(err);
    const other = new Response("x", { headers: { "content-type": "text/html" } });
    expect(applySiteHygiene(other, new URL("https://preview.workers.dev/venue/x"))).toBe(other);
  });

  it("adds a canonical link only when the page has none", async () => {
    // a tiny stand-in for HTMLRewriter: records the handlers and applies them to a string
    class FakeRewriter {
      handlers: Array<[string, { element?(el: unknown): void }]> = [];
      on(sel: string, h: { element?(el: unknown): void }) { this.handlers.push([sel, h]); return this; }
      transform(r: Response) {
        const run = async () => {
          let text = await r.text();
          let endCb: ((t: { before(html: string): void }) => void) | null = null;
          for (const [sel, h] of this.handlers) {
            if (sel.startsWith("link") && /rel="canonical"/.test(text)) h.element?.({});
            if (sel === "head") h.element?.({ onEndTag(cb: (t: { before(html: string): void }) => void) { endCb = cb; } });
          }
          let inserted = "";
          (endCb as ((t: { before(html: string): void }) => void) | null)?.({ before(html: string) { inserted = html; } });
          text = text.replace("</head>", `${inserted}</head>`);
          return new Response(text, r);
        };
        return run() as unknown as Response;
      }
    }
    const page = (head: string) => new Response(`<html><head>${head}</head><body></body></html>`, { headers: { "content-type": "text/html" } });
    const add = await (applySiteHygiene(page(""), new URL("https://westpeek.live/pricing"), FakeRewriter) as unknown as Promise<Response>);
    expect(await add.text()).toContain('<link rel="canonical" href="https://westpeek.live/pricing">');
    const keep = await (applySiteHygiene(page('<link rel="canonical" href="https://westpeek.live/x">'), new URL("https://westpeek.live/pricing"), FakeRewriter) as unknown as Promise<Response>);
    const kept = await keep.text();
    expect(kept.match(/rel="canonical"/g)?.length).toBe(1);
  });
});
