/**
 * WebKit reports a same-origin fetch that a page navigation cancels in flight as a pageerror
 * ("<url> due to access control checks."); Chromium reports it as ERR_ABORTED, which the seq-bin
 * watcher already ignores (run 51461897934: the production-access prefetch, WebKit tablet and 320).
 *
 * Next's own RSC prefetch (`?_rsc=<hash>`, or `&_rsc=` after a query) is not ours to abort, so the walk excuses exactly that
 * one shape, and only while a navigation of the page is under way (from its request until one
 * second after the main frame has committed). The same message on a page that is not
 * navigating stays a finding. A named entry in journeys.json could not say "only during a
 * navigation", which is why this lives here and not in the allow-list.
 */
export const NAVIGATION_GRACE_MS = 1000;
export const CANCELLED_PREFETCH = "RSC prefetch cancelled by a navigation (WebKit)";

const PREFETCH_MESSAGE = /[?&]_rsc=[A-Za-z0-9]+ due to access control checks\.?$/;

export type NavWindow = { startedAt: number | null; settledAt: number | null };
export type FindingLike = { kind: string; message: string; allowedBy?: string };

/** True only for a pageerror of the prefetch shape that arrives inside a navigation. */
export function isCancelledPrefetch(f: FindingLike, now: number, nav: NavWindow): boolean {
  if (f.kind !== "pageerror" || !PREFETCH_MESSAGE.test(f.message)) return false;
  if (nav.startedAt === null || now < nav.startedAt) return false;
  return nav.settledAt === null || now <= nav.settledAt + NAVIGATION_GRACE_MS;
}

type Listener = (...args: any[]) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
export type PageLike = { on: (event: string, cb: Listener) => unknown; mainFrame: () => unknown };

/**
 * Attach BEFORE the seq-bin watcher, so that each pageerror is seen here first; the verdict is
 * written on the finding the watcher pushed for that same event (read after it has run).
 */
export function guardCancelledPrefetch(page: PageLike, sink: FindingLike[], clock: () => number = Date.now) {
  const nav: NavWindow = { startedAt: null, settledAt: null };
  page.on("request", (r: { isNavigationRequest: () => boolean; frame: () => unknown }) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) { nav.startedAt = clock(); nav.settledAt = null; }
  });
  page.on("framenavigated", (frame: unknown) => { if (frame === page.mainFrame() && nav.startedAt !== null) nav.settledAt = clock(); });
  page.on("pageerror", () => {
    const before = sink.length;
    const at = clock();
    queueMicrotask(() => {
      const f = sink[sink.length - 1];
      if (sink.length === before + 1 && f && isCancelledPrefetch(f, at, nav)) f.allowedBy = CANCELLED_PREFETCH;
    });
  });
}
