import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { devices, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { testAddressFor } from "../fixtures";
import { guardCancelledPrefetch, type PageLike } from "./cancelledFetch";

/**
 * Shared pieces of the phone click-through (clickthrough-390.spec.ts) and the full site walk
 * (walk/site-walk.spec.ts), written once.
 *
 * The WALK_ERROR watcher and the SCROLL_JUMP scroll check are NOT rewritten here: they are the
 * shared seq-bin journeys-lib (journeys-lib/walk-watch.mjs and scroll-check.mjs), loaded from the
 * folder SEQ_BIN_JOURNEYS_LIB points at (the workflow checks seq-bin out at a pinned commit). If it
 * is missing the walk stops by name (WALK_TOOL_MISSING) instead of passing without the checks.
 */

/** Links a click-through must not follow: they sign someone out, download a file or call the API. */
export const NEVER_TAP = /(^\/api\/)|logout|log-out|sign-?out|\.(pdf|ics|csv|zip|png|jpe?g|svg|xml|txt)(\?|$)/i;

/** The same-origin links a person can see on the page right now, as paths (with query), in page order. */
export async function visibleLinks(page: Page, from: string) {
  const hrefs = await page.locator("a[href]:visible").evaluateAll((links) => links.map((link) => link.getAttribute("href") || ""));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const href of hrefs) {
    if (!href || href.startsWith("#") || /^(mailto|tel|javascript):/i.test(href)) continue;
    let url: URL;
    try { url = new URL(href, page.url()); } catch { continue; }
    if (url.origin !== new URL(page.url()).origin) continue;
    const p = `${url.pathname}${url.search}`;
    if (url.pathname === from || NEVER_TAP.test(p) || seen.has(p)) continue;
    seen.add(p);
    out.push(p);
  }
  return out;
}

/** A phone at an exact width (the 390 px click-through). */
export async function phone(browser: Browser, width = 390) {
  const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width, height: 844 } });
  return { context, page: await context.newPage() };
}

// ---------------------------------------------------------------------------------------------
// The seq-bin libs
// ---------------------------------------------------------------------------------------------

export type WalkFinding = { kind: string; page: string; step: string; message: string; requestUrl?: string; allowedBy?: string };
export type ScrollFinding = { level: "fail" | "warn"; kind: string; message: string };
export type Allow = { name: string; reason: string };
export type Tools = {
  watchPage: (page: Page, o: { allowedHosts: Set<string>; ctx: { step: string; aborted: Set<string> }; sink: WalkFinding[]; allow: Allow[] }) => { checkImages: () => Promise<void> };
  distinct: (f: WalkFinding[]) => WalkFinding[];
  open: (f: WalkFinding[]) => WalkFinding[];
  line: (f: WalkFinding) => string;
  checkAllowList: (list: unknown, baseUrls?: string[]) => string[];
  scrollRun: (o: Record<string, unknown>) => Promise<{ findings: ScrollFinding[]; notes: string[]; cls: number | null; steps: number }>;
  VIEWPORTS: Record<string, { width: number; height: number; touch: boolean; full: boolean }>;
};

// A native import: Playwright compiles tests to CommonJS, which would turn import() into require().
const nativeImport = new Function("u", "return import(u)") as (u: string) => Promise<Record<string, unknown>>;
let tools: Tools | null = null;

export async function loadTools(): Promise<Tools> {
  if (tools) return tools;
  const dir = process.env.SEQ_BIN_JOURNEYS_LIB;
  if (!dir || !fs.existsSync(path.join(dir, "walk-watch.mjs")) || !fs.existsSync(path.join(dir, "scroll-check.mjs"))) {
    throw new Error("WALK_TOOL_MISSING: SEQ_BIN_JOURNEYS_LIB must point at seq-bin's journeys-lib (walk-watch.mjs, scroll-check.mjs); the walk never runs without its error and scroll checks");
  }
  const watch = await nativeImport(pathToFileURL(path.join(dir, "walk-watch.mjs")).href);
  const scroll = await nativeImport(pathToFileURL(path.join(dir, "scroll-check.mjs")).href);
  // The manual is a 47,000 px page: 60 steps of 0.7 screens never reach its bottom, which is a limit of the walk, not a bug of the page.
  const limits = (scroll as { LIMITS?: { maxSteps?: number } }).LIMITS;
  if (limits && typeof limits.maxSteps === "number") limits.maxSteps = Math.max(limits.maxSteps, 150);
  // Every page the walk watches also gets the cancelled-prefetch guard (see cancelledFetch.ts), attached before the watcher.
  const rawWatchPage = (watch as { watchPage: Tools["watchPage"] }).watchPage;
  const watchPage: Tools["watchPage"] = (page, o) => { guardCancelledPrefetch(page as unknown as PageLike, o.sink); return rawWatchPage(page, o); };
  tools = { ...(watch as object), ...(scroll as object), watchPage } as unknown as Tools;
  return tools;
}

export type WalkSettings = { vpName: string; browserName: string; outDir: string; allow: Allow[]; allowedHosts: Set<string>; base: string };

export function walkSettings(baseURL: string, browserName: string): WalkSettings {
  const vpName = process.env.WALK_VIEWPORT || "phone";
  const outDir = path.resolve(process.env.WALK_OUT || "walk-out");
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(__dirname, "..", "walk", "journeys.json");
  const allow = (JSON.parse(fs.readFileSync(file, "utf8")).allow_errors || []) as Allow[];
  const base = new URL(baseURL);
  return { vpName, browserName, outDir, allow, allowedHosts: new Set([base.host]), base: base.origin };
}

// ---------------------------------------------------------------------------------------------
// One person's walk
// ---------------------------------------------------------------------------------------------

/** Never tapped by the generic pass: they pay, send, delete, sign out or change what other people see. */
export const DENY_TAP = /pay|checkout|buy|purchase|send|email|invite|delete|remove|revoke|reset|rotate|clear|archive|cancel|sign.?out|log.?out|submit|publish|approve|reject|save|create|import|export|download|upload|go live|end |stop|kick|ban|block|mute|unlock|lock|replay|retry|resend|test/i;

export type PersonaWalk = {
  persona: string;
  pages: string[];
  linksChecked: number;
  taps: number;
  forms: number;
  scrolled: number;
  findings: WalkFinding[];
  scrollFindings: Array<ScrollFinding & { page: string }>;
  problems: string[];
};

export type PersonaOptions = {
  browser: Browser;
  settings: WalkSettings;
  tools: Tools;
  persona: string;
  storageState: Awaited<ReturnType<BrowserContext["storageState"]>> | undefined;
  starts: string[];
  cap: number;
  extra?: (page: Page, note: (message: string) => void) => Promise<void>;
};

const FORBIDDEN_BODY = ["Internal Server Error", "Application error", "__next_error__", "This page could not be found", "NEXT_REDIRECT"];

function contextOptions(settings: WalkSettings, tools: Tools, persona: string, storageState: PersonaOptions["storageState"]) {
  const vp = tools.VIEWPORTS[settings.vpName];
  return {
    viewport: { width: vp.width, height: vp.height },
    isMobile: vp.touch && settings.browserName === "chromium",
    hasTouch: vp.touch,
    storageState,
    // Each person comes from their own private address, as in fixtures.ts, so the sign-in limits see one visitor each.
    extraHTTPHeaders: { "cf-connecting-ip": testAddressFor(`walk:${persona}:${settings.vpName}:${settings.browserName}`) },
    permissions: settings.browserName === "chromium" ? ["camera", "microphone"] : [],
  };
}

/**
 * One person walks the site: visits each start page and every page reachable by a visible link
 * (up to `cap`), checks each page, taps what is safe to tap, requests every same-site link it sees
 * (a dead link is a finding), then runs the scroll check on every page it reached, signed in the same way.
 */
export async function walkPersona(o: PersonaOptions): Promise<PersonaWalk> {
  const { browser, settings, tools, persona } = o;
  const out: PersonaWalk = { persona, pages: [], linksChecked: 0, taps: 0, forms: 0, scrolled: 0, findings: [], scrollFindings: [], problems: [] };
  const sink = out.findings;
  const problem = (where: string, message: string) => out.problems.push(`WALK_ERROR page on ${where}: ${message}`);
  const slug = `${persona}-${settings.vpName}-${settings.browserName}`;
  const videoDir = fs.mkdtempSync(path.join(settings.outDir, ".walk-video-"));
  const context = await browser.newContext({ ...contextOptions(settings, tools, persona, o.storageState), recordVideo: { dir: videoDir, size: tools.VIEWPORTS[settings.vpName] } } as never);
  const page = await context.newPage();
  const ctx = { step: "load", aborted: new Set<string>() };
  const watcher = tools.watchPage(page, { allowedHosts: settings.allowedHosts, ctx, sink, allow: settings.allow });
  const queue = [...o.starts];
  const queued = new Set(queue.map((p) => p.split("?")[0]));
  const checkedLinks = new Map<string, number>();

  try {
    while (queue.length && out.pages.length < o.cap) {
      const target = queue.shift() as string;
      ctx.step = `open ${target}`;
      // Let the page's own background prefetches finish: WebKit reports one cut short by a navigation as a page error.
      await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
      const response = await page.goto(target, { waitUntil: "load", timeout: 30_000 }).catch((e) => { problem(target, `could not open: ${String(e.message).split("\n")[0]}`); return null; });
      if (!response) continue;
      await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => undefined);
      const here = new URL(page.url());
      const at = `${here.pathname}${here.search}`;
      if (response.status() >= 400) { problem(at, `the page answered ${response.status()}`); continue; }
      out.pages.push(at);
      await inspectPage(page, at, settings, problem);
      await watcher.checkImages();

      // Every same-site link on the page must answer (a dead link is a finding), visible or not.
      ctx.step = `links on ${at}`;
      const hrefs = await page.locator("a[href]").evaluateAll((links) => links.map((l) => l.getAttribute("href") || ""));
      for (const href of Array.from(new Set(hrefs))) {
        if (!href || href.startsWith("#") || /^(mailto|tel|javascript|sms):/i.test(href)) continue;
        let url: URL;
        try { url = new URL(href, page.url()); } catch { problem(at, `a link with a broken address: ${href.slice(0, 80)}`); continue; }
        if (url.origin !== settings.base) continue;
        const key = `${url.pathname}${url.search}`;
        if (/logout|log-out|sign-?out/i.test(key) || key.startsWith("/api/") || checkedLinks.has(key)) continue;
        if (checkedLinks.size >= 160) break;
        const res = await context.request.get(key, { failOnStatusCode: false, maxRedirects: 5, timeout: 20_000 }).catch(() => null);
        checkedLinks.set(key, res?.status() ?? 0);
        if (!res || res.status() >= 400) problem(at, `dead link ${key} answered ${res ? res.status() : "nothing"}`);
      }
      out.linksChecked = checkedLinks.size;

      // Controls: open what opens, close what closes, never what pays, sends or deletes.
      ctx.step = `controls on ${at}`;
      await tapControls(page, at, out, problem);
      if (new URL(page.url()).pathname !== here.pathname) await page.goto(at, { waitUntil: "load" }).catch(() => undefined);
      await emptyForms(page, at, out, problem);
      if (new URL(page.url()).pathname !== here.pathname) await page.goto(at, { waitUntil: "load" }).catch(() => undefined);

      // On to the pages a person can see links to.
      for (const next of await visibleLinks(page, here.pathname)) {
        const bare = next.split("?")[0];
        if (queued.has(bare)) continue;
        queued.add(bare);
        queue.push(next);
      }
    }
    if (o.extra) { ctx.step = "scripted steps"; await o.extra(page, (m) => problem(page.url(), m)); }
  } finally {
    const video = page.video();
    await context.close();
    await video?.saveAs(path.join(settings.outDir, `${slug}-walk.webm`)).catch(() => undefined);
    fs.rmSync(videoDir, { recursive: true, force: true });
  }

  // The scroll check on every page reached, as the same person (scrollRun opens its own context).
  const wrapped = { newContext: (opts: Record<string, unknown>) => browser.newContext({ ...opts, storageState: o.storageState, extraHTTPHeaders: contextOptions(settings, tools, persona, o.storageState).extraHTTPHeaders } as never) };
  for (const at of out.pages) {
    // When a scroll step lands off its mark, say when each wheel arrived and where the page was: a late wheel and a busy page look different.
    const trace: string[] = [];
    const r = await tools.scrollRun({
      browser: wrapped, browserName: settings.browserName, vpName: settings.vpName, url: new URL(at, settings.base).href, outDir: settings.outDir,
      onPage: (p: Page, c: { step: string; aborted: Set<string> }) => {
        c.step = `scroll check ${at}`;
        // Desktop WebKit animates a wheel step on its own clock: the traces of run 51447648472 show a 630 px wheel landing at 882, 839 or 1469 px.
        // Scroll it with scrollBy, the way the tool already does in mobile WebKit; Chromium keeps the real wheel.
        if (settings.browserName === "webkit") (p.mouse as unknown as { wheel: (dx: number, dy: number) => Promise<void> }).wheel = (_dx, dy) => p.evaluate((d) => { window.scrollBy({ top: d, left: 0, behavior: "instant" }); return new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))); }, dy);
        // A real wheel returns after its scroll events have fired. The tool judges "the gesture moved the page" from those events and, when one is late, scrolls the step a second time
        // (run 51454549327: the page was at 630, one step should reach 1260, it reached the bottom at 1589). The two frames let the scroll event fire before the call returns.
        p.on("console", (m) => { if (m.text().startsWith("WHEELTRACE")) { trace.push(m.text()); if (trace.length > 60) trace.shift(); } });
        void p.addInitScript(() => {
          const t0 = performance.now();
          const say = (what: string) => console.debug(`WHEELTRACE +${Math.round(performance.now() - t0)}ms ${what} y=${Math.round(scrollY)}`);
          addEventListener("wheel", (e) => say(`wheel dy=${Math.round(e.deltaY)} on ${(e.target as Element | null)?.tagName ?? "?"}`), { capture: true, passive: true });
          addEventListener("scrollend", () => say("scrollend"), { passive: true });
        });
        return tools.watchPage(p, { allowedHosts: settings.allowedHosts, ctx: c, sink, allow: settings.allow });
      },
    }).catch((e: Error) => ({ findings: [{ level: "fail" as const, kind: "load", message: `scroll check could not run: ${e.message.split("\n")[0]}` }], notes: [], cls: null, steps: 0 }));
    out.scrolled++;
    if (r.findings.some((f) => f.kind === "jump")) console.log(`WHEELTRACE for ${at} (last ${trace.length} events):\n${trace.join("\n")}`);
    for (const f of r.findings) out.scrollFindings.push({ ...f, page: at });
  }
  return out;
}

async function inspectPage(page: Page, at: string, settings: WalkSettings, problem: (where: string, message: string) => void) {
  const body = await page.locator("body").innerText({ timeout: 10_000 }).catch(() => "");
  for (const term of FORBIDDEN_BODY) if (body.includes(term)) problem(at, `the page shows "${term}"`);
  const heading = await page.locator("h1, h2").first().innerText({ timeout: 5_000 }).catch(() => "");
  if (!heading.trim()) problem(at, "the page has no heading");
  if (body.trim().split(/\s+/).length <= 8) problem(at, "the page has hardly any words on it");
  const w = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: window.innerWidth }));
  if (w.page > w.screen) {
    // Name what makes the page wide: hide parts one at a time and follow the part whose removal shrinks the page most, down to the element itself.
    const wide = await page.evaluate(() => {
      const root = document.documentElement;
      const label = (el: Element) => {
        const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 3).join(".") : "";
        return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls ? `.${cls}` : ""}`;
      };
      const path: string[] = [];
      let node: Element = document.body;
      const width = root.scrollWidth;
      for (let depth = 0; depth < 12; depth++) {
        let best: { el: HTMLElement; width: number } | null = null;
        for (const child of Array.from(node.children) as HTMLElement[]) {
          if (child.getBoundingClientRect().width === 0 && child.getBoundingClientRect().height === 0) continue;
          const before = child.style.display;
          child.style.display = "none";
          const after = root.scrollWidth;
          child.style.display = before;
          if (after < width && (!best || after < best.width)) best = { el: child, width: after };
        }
        if (!best) break;
        node = best.el;
        const r = node.getBoundingClientRect();
        path.push(`${label(node)} (right ${Math.round(r.right)}, width ${Math.round(r.width)}; page is ${best.width} px with it hidden)`);
      }
      // The last part named, in detail: its own scroll size, what it shows, and the column sizes of its grid parents.
      const leaf = node as HTMLElement;
      const grids: string[] = [];
      for (let up: Element | null = leaf.parentElement; up && grids.length < 3; up = up.parentElement) {
        const cs = getComputedStyle(up);
        if (cs.display.includes("grid")) grids.push(`${label(up)} columns ${cs.gridTemplateColumns}`);
      }
      const shown = ((leaf as HTMLSelectElement).selectedOptions?.[0]?.textContent ?? leaf.textContent ?? "").trim().slice(0, 40);
      path.push(`leaf scrollWidth ${leaf.scrollWidth}, clientWidth ${leaf.clientWidth}, shows "${shown}", ${grids.join("; ") || "no grid parent"}`);
      // Try one remedy at a time on the part and say what the page measures with it: the first row that reaches the screen width is the fix to make.
      const focused = document.activeElement === leaf;
      const tries: Array<[string, () => () => void]> = [
        ["blur", () => { leaf.blur(); return () => undefined; }],
        ["overflow clip", () => { leaf.style.overflow = "clip"; return () => { leaf.style.overflow = ""; }; }],
        ["no outline", () => { leaf.style.outline = "none"; return () => { leaf.style.outline = ""; }; }],
        ["no appearance", () => { leaf.style.setProperty("-webkit-appearance", "none"); leaf.style.appearance = "none"; return () => { leaf.style.removeProperty("-webkit-appearance"); leaf.style.appearance = ""; }; }],
        ["parent contain paint", () => { const p = leaf.parentElement as HTMLElement; p.style.contain = "paint"; return () => { p.style.contain = ""; }; }],
        ["no transform or filter", () => { leaf.style.transform = "none"; leaf.style.filter = "none"; return () => { leaf.style.transform = ""; leaf.style.filter = ""; }; }],
      ];
      const results = tries.map(([name, apply]) => { const undo = apply(); const w2 = root.scrollWidth; undo(); return `${name} ${w2}`; });
      path.push(`remedies (page px with it applied; focused=${focused}): ${results.join(", ")}`);
      return path.slice(-6);
    }).catch(() => [] as string[]);
    problem(at, `scrolls sideways at ${settings.vpName}: page ${w.page} px, screen ${w.screen} px; past the edge: ${wide.join(" | ") || "unknown"}`);
  }
  // A person using a screen reader hears nothing for a button, link or field with no name.
  for (const bare of await unnamedControls(page)) problem(at, `a control has no accessible name: ${bare}`);
}

/** Visible buttons, links and fields with no text, label, aria-label, title, alt or placeholder (outerHTML, trimmed). */
export async function unnamedControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const shown = (el: Element) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden" && !el.closest("[hidden],[inert],[aria-hidden=true]"); };
    const named = (el: Element) => {
      const h = el as HTMLElement & { value?: string; labels?: NodeListOf<HTMLLabelElement> | null; placeholder?: string };
      if ((h.getAttribute("aria-label") || "").trim() || (h.getAttribute("title") || "").trim()) return true;
      const by = h.getAttribute("aria-labelledby");
      if (by && by.split(/\s+/).some((id) => (document.getElementById(id)?.textContent || "").trim())) return true;
      if ((h.textContent || "").trim() || (h.innerText || "").trim()) return true;
      if (Array.from(h.querySelectorAll("img[alt]")).some((i) => (i.getAttribute("alt") || "").trim())) return true;
      if (h.tagName === "INPUT" && ["submit", "button", "reset"].includes((h as HTMLInputElement).type) && (h.value || "").trim()) return true;
      if (h.labels && Array.from(h.labels).some((l) => (l.textContent || "").trim())) return true;
      return Boolean((h.placeholder || "").trim());
    };
    const sel = 'button, a[href], [role="button"], select, textarea, input:not([type="hidden"])';
    return Array.from(document.querySelectorAll(sel)).filter((el) => shown(el) && !named(el)).slice(0, 5).map((el) => el.outerHTML.replace(/\s+/g, " ").slice(0, 140));
  });
}

async function tapControls(page: Page, at: string, out: PersonaWalk, problem: (where: string, message: string) => void) {
  const candidates = page.locator('button[aria-expanded]:visible, summary:visible, [role="tab"]:visible');
  const count = Math.min(await candidates.count(), 10);
  for (let i = 0; i < count; i++) {
    const control = candidates.nth(i);
    const label = ((await control.innerText({ timeout: 2_000 }).catch(() => "")) || (await control.getAttribute("aria-label")) || "").trim().slice(0, 40);
    if (DENY_TAP.test(label)) continue;
    const role = await control.getAttribute("role");
    const before = await control.getAttribute("aria-expanded");
    const tag = await control.evaluate((n) => n.tagName.toLowerCase());
    const open = tag === "summary" ? await control.evaluate((n) => (n.parentElement as HTMLDetailsElement).open) : null;
    await control.scrollIntoViewIfNeeded({ timeout: 3_000 }).catch(() => undefined);
    let why = "";
    const tapped = await control.click({ timeout: 4_000 }).then(() => true).catch((e: Error) => { why = String(e.message).split("\n").filter((l) => /intercepts|outside|not stable|not visible|detached|obscured|subtree/i.test(l)).slice(0, 3).join(" ").slice(0, 420) || String(e.message).split("\n")[0].slice(0, 160); return false; });
    if (!tapped) { problem(at, `"${label}" could not be tapped: ${why}`); continue; }
    out.taps++;
    await page.waitForTimeout(250);
    if (before !== null && (await control.getAttribute("aria-expanded").catch(() => before)) === before) problem(at, `"${label}" was tapped and did not open or close`);
    if (role === "tab" && (await control.getAttribute("aria-selected").catch(() => "true")) !== "true") problem(at, `tab "${label}" was tapped and is not selected`);
    if (open !== null && (await control.evaluate((n) => (n.parentElement as HTMLDetailsElement).open).catch(() => open)) === open) problem(at, `"${label}" was tapped and did not open or close`);
    if (new URL(page.url()).pathname !== new URL(at, page.url()).pathname) { await page.goBack().catch(() => undefined); continue; }
    // A dialog that took the screen is closed with its own Close button, as a person would.
    const dialog = page.locator('[role="dialog"]:visible').first();
    if (await dialog.count()) {
      const close = dialog.getByRole("button", { name: /close/i }).first();
      if (await close.count()) await close.click({ timeout: 3_000 }).catch(() => undefined);
      else await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
    }
    // A person closes a menu they opened; one left open (a fixed bottom sheet) would sit over the next control.
    const nowOpen = tag === "summary"
      ? await control.evaluate((n) => (n.parentElement as HTMLDetailsElement).open).catch(() => false)
      : (await control.getAttribute("aria-expanded").catch(() => null)) === "true";
    const wasOpen = tag === "summary" ? open === true : before === "true";
    if (nowOpen && !wasOpen && role !== "tab") await control.click({ timeout: 3_000 }).catch(() => undefined);
  }
}

/** A form with a required, empty field must refuse on the spot and stay put; nothing is posted. */
async function emptyForms(page: Page, at: string, out: PersonaWalk, problem: (where: string, message: string) => void) {
  const forms = page.locator("form:visible");
  const count = Math.min(await forms.count(), 6);
  for (let i = 0; i < count; i++) {
    const form = forms.nth(i);
    const required = form.locator("input[required]:visible, textarea[required]:visible, select[required]:visible");
    if (!(await required.count())) continue;
    const empty = await required.evaluateAll((els) => els.every((e) => !(e as HTMLInputElement).value));
    if (!empty) continue;
    const submit = form.locator('button[type="submit"], button:not([type]), input[type="submit"]').first();
    if (!(await submit.count()) || !(await submit.isVisible())) continue;
    const label = ((await submit.innerText().catch(() => "")) || "").trim().slice(0, 40);
    // An empty required form is refused by the browser itself: nothing leaves the page.
    const posted: string[] = [];
    const watch = (r: { method(): string; url(): string }) => { if (r.method() !== "GET") posted.push(`${r.method()} ${r.url()}`); };
    page.on("request", watch);
    await submit.click({ timeout: 4_000 }).catch(() => undefined);
    await page.waitForTimeout(300);
    page.off("request", watch);
    out.forms++;
    if (posted.length) problem(at, `form "${label}" posted while its required fields were empty: ${posted[0]}`);
    const stillInvalid = await required.first().evaluate((e) => !(e as HTMLInputElement).validity.valid).catch(() => true);
    if (!stillInvalid) problem(at, `form "${label}" did not hold an empty required field`);
  }
}

/** All findings of one person as one-line problems, split into those that fail the walk and those that only warn. */
export function judge(tools: Tools, walk: PersonaWalk) {
  const fails = [
    ...walk.problems,
    ...tools.open(walk.findings).map((f) => tools.line(f)),
    ...walk.scrollFindings.filter((f) => f.level === "fail").map((f) => `SCROLL_JUMP ${f.kind} on ${f.page}: ${f.message}`),
  ];
  const warns = walk.scrollFindings.filter((f) => f.level === "warn").map((f) => `warn ${f.kind} on ${f.page}: ${f.message}`);
  const allowed = tools.distinct(walk.findings).filter((f) => f.allowedBy).map((f) => `ALLOWED ${f.kind} on ${f.page}: ${f.message} [${f.allowedBy}]`);
  return { fails: Array.from(new Set(fails)), warns, allowed };
}

export function writeReport(settings: WalkSettings, walk: PersonaWalk, verdict: ReturnType<typeof judge>) {
  const file = path.join(settings.outDir, `walk-${walk.persona}-${settings.vpName}-${settings.browserName}.json`);
  fs.writeFileSync(file, JSON.stringify({ persona: walk.persona, vp: settings.vpName, browser: settings.browserName, pages: walk.pages, linksChecked: walk.linksChecked, taps: walk.taps, forms: walk.forms, scrolled: walk.scrolled, ...verdict }, null, 2));
}
