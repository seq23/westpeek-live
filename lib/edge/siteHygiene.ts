// Search hygiene applied once, at the Worker edge, to every page (site sweep 24 Dec 2026):
// - plain http:// on the public host goes to https:// with one 301;
// - every HTML page without a <link rel="canonical"> gets one naming its own https URL (no query);
// - sign-in and demo rooms are told not to be indexed (they are linked from public pages, so crawlers find them).
// Pure decisions live here so they are tested in Node; the HTMLRewriter step runs only inside the Worker.

const PUBLIC_HOSTS = new Set(["westpeek.live", "www.westpeek.live"]);

/** The https URL to send a plain-http request to, or null when it should be served as is. */
export function httpsRedirectTarget(url: URL): string | null {
  if (url.protocol !== "http:" || !PUBLIC_HOSTS.has(url.hostname)) return null;
  const to = new URL(url.href);
  to.protocol = "https:";
  to.port = "";
  return to.href;
}

/** Pages that must never be listed in search: sign-in gates and venue rooms (the demo lobby included). */
export function isNoindexPath(pathname: string): boolean {
  return pathname === "/production-access" || pathname.startsWith("/production-access/") || pathname.startsWith("/venue/");
}

/** The canonical URL for a page: https, the bare public host, the path without a trailing slash, no query. */
export function canonicalFor(url: URL): string {
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : "/";
  return `https://westpeek.live${path}`;
}

type RewriterLike = {
  on(selector: string, handlers: { element?(el: unknown): void }): RewriterLike;
  onDocument?(h: unknown): RewriterLike;
  transform(r: Response): Response;
};

/** Adds the canonical link (when missing) and the noindex header. Leaves non-HTML and non-200 answers alone. */
export function applySiteHygiene(response: Response, url: URL, Rewriter?: new () => RewriterLike): Response {
  if (!PUBLIC_HOSTS.has(url.hostname)) return response;
  const type = response.headers.get("content-type") || "";
  if (response.status !== 200 || !/text\/html/i.test(type)) return response;
  let out = response;
  if (isNoindexPath(url.pathname)) {
    out = new Response(out.body, out);
    out.headers.set("x-robots-tag", "noindex");
    return out;
  }
  if (!Rewriter) return out;
  let hasCanonical = false;
  const href = canonicalFor(url);
  return new Rewriter()
    .on('link[rel="canonical"]', { element() { hasCanonical = true; } })
    .on("head", {
      element(el: unknown) {
        (el as { onEndTag(cb: (t: { before(html: string, o: { html: boolean }): void }) => void): void }).onEndTag((tag) => {
          if (!hasCanonical) tag.before(`<link rel="canonical" href="${href}">`, { html: true });
        });
      },
    })
    .transform(out);
}
