import { writeFileSync, mkdirSync } from "node:fs";
import { test, type Page } from "../fixtures";
import { requiredDay1Default } from "../helpers/day1AccessDefaults";

/** Temporary (never merged): dumps every control, overflow, error and a picture of each studio page. */
const OUT = process.env.WALK_OUT || "walk-out";
const VW = process.env.WALK_VIEWPORT || "phone";
const SIZES: Record<string, { width: number; height: number }> = { phone: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, desktop: { width: 1440, height: 900 }, small: { width: 320, height: 640 } };

test.setTimeout(20 * 60 * 1000);

test("recon studio pages", async ({ browser, browserName, baseURL }) => {
  mkdirSync(OUT, { recursive: true });
  const report: Record<string, unknown>[] = [];
  const context = await browser.newContext({ baseURL, viewport: SIZES[VW], hasTouch: VW === "phone", permissions: browserName === "chromium" ? ["camera", "microphone", "clipboard-read", "clipboard-write"] : [] });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", (e) => errors.push(`pageerror ${String(e).slice(0, 200)}`));
  page.on("response", (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.request().method()} ${r.url().replace(baseURL || "", "")}`); });

  const save = () => writeFileSync(`${OUT}/recon-${browserName}-${VW}.json`, JSON.stringify(report, null, 1));

  async function look(name: string, path: string, after?: (p: Page) => Promise<void>) {
    errors.length = 0;
    const row: Record<string, unknown> = { name, path };
    try {
      const response = await page.goto(path, { waitUntil: "load" });
      row.status = response?.status();
      await page.waitForTimeout(1500);
      if (after) await after(page);
      await page.evaluate(() => document.querySelectorAll("details").forEach((d) => { (d as HTMLDetailsElement).open = true; }));
      for (const toggle of await page.locator("[data-testid$='-toggle'][aria-expanded='false']").all()) await toggle.click({ timeout: 3000 }).catch(() => undefined);
      await page.waitForTimeout(800);
      row.url = page.url().replace(baseURL || "", "");
      row.overflow = await page.evaluate(() => {
        const w = document.documentElement.clientWidth;
        const wide = Array.from(document.querySelectorAll("body *")).filter((el) => {
          const r = el.getBoundingClientRect();
          if (!r.width || r.right <= w + 1) return false;
          let p = el.parentElement;
          while (p && p !== document.body) { if (/(auto|scroll|hidden)/.test(getComputedStyle(p).overflowX)) return false; p = p.parentElement; }
          return true;
        });
        return { client: w, scroll: document.documentElement.scrollWidth, wide: wide.slice(0, 6).map((el) => `${el.tagName} ${el.getAttribute("data-testid") || ""} ${(el.textContent || "").trim().slice(0, 40)}`) };
      });
      row.controls = await page.evaluate(() => Array.from(document.querySelectorAll("a[href],button,summary,input:not([type=hidden]),select,textarea")).filter((el) => (el as HTMLElement).offsetParent !== null || getComputedStyle(el).position === "fixed").map((el) => {
        const r = el.getBoundingClientRect();
        const label = ((el.textContent || "").trim() || el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("name") || "").replace(/\s+/g, " ").slice(0, 40);
        return `${el.tagName.toLowerCase()}|${label}|${el.getAttribute("href") || ""}|${el.getAttribute("data-testid") || ""}|${Math.round(r.width)}x${Math.round(r.height)}${(el as HTMLButtonElement).disabled ? "|DISABLED" : ""}`;
      }));
      row.text = (await page.locator("main").first().innerText({ timeout: 3000 }).catch(() => page.locator("body").innerText())).replace(/\n+/g, " / ").slice(0, 2500);
      await page.screenshot({ path: `${OUT}/${browserName}-${VW}-${name}.png`, fullPage: true }).catch(async () => { await page.screenshot({ path: `${OUT}/${browserName}-${VW}-${name}.png` }); });
    } catch (error) {
      row.failed = String(error).slice(0, 400);
    }
    row.errors = Array.from(new Set(errors)).slice(0, 12);
    report.push(row);
    save();
  }

  // Visitor with no session first.
  for (const [name, path] of [["anon-owner", "/app/owner"], ["anon-miles-memory", "/app/owner/miles-memory"], ["anon-events-new", "/app/events/new"], ["anon-launchpad", "/production-access/launchpad"], ["anon-settings", "/app/settings"], ["anon-video-main", "/app/events/event-summit/video/main-stage"]] as const) await look(name, path);

  await look("owner-gate", "/production-access/owner");
  await page.getByLabel(/owner master password/i).fill(process.env.E2E_OWNER_PASSWORD || process.env.OWNER_MASTER_ACCESS_PASSWORD || requiredDay1Default("OWNER_MASTER_ACCESS_PASSWORD"));
  await page.getByRole("button", { name: /enter owner workspace/i }).click();
  await page.waitForURL(/\/app/);

  await look("owner-empty", "/app/owner");
  await look("miles-memory-empty", "/app/owner/miles-memory");

  // One live Room and one draft, made the way the owner makes them.
  const made: Record<string, string> = {};
  async function make(kind: "now" | "later", label: string) {
    await page.goto("/app/events/new");
    await page.getByTestId(`when-${kind}`).check();
    await page.getByLabel(/^Event name/i).fill(`${label} ${browserName} ${Date.now() % 100000}`);
    if (kind === "later") {
      const start = page.locator("input[type='datetime-local'], input[type='date']").first();
      if (await start.count()) await start.fill((await start.getAttribute("type")) === "date" ? "2027-03-03" : "2027-03-03T10:00");
    } else await page.getByLabel(/^Format/i).selectOption("room");
    await page.getByTestId("create-event-submit").click();
    await page.waitForTimeout(3000);
    made[`${kind}Url`] = page.url().replace(baseURL || "", "");
    const hit = made[`${kind}Url`].match(/(?:venue|events)\/([a-z0-9-]+)/i);
    if (hit) made[kind] = hit[1];
  }
  await look("events-new", "/app/events/new");
  await make("now", "Ended Show");
  await make("later", "Later Show");
  await make("now", "Live Show");
  report.push({ name: "made", ...made });
  save();

  const id = made.now;
  await look("owner", "/app/owner");
  await look("events", "/app/events");
  await look("event", `/app/events/${id}`);
  await look("event-access", `/app/events/${id}/access`);
  await look("app-settings", "/app/settings");
  await look("launchpad", "/production-access/launchpad");
  await look("how-miles", "/how-miles-works");
  await look("miles-memory", "/app/owner/miles-memory");
  await look("lobby", `/venue/${id}/lobby`);
  await look("stage", `/venue/${id}/stage`);
  await look("crew", `/crew/events/${id}`);
  await look("video-green", `/app/events/${id}/video/green-room`);
  await look("video-back", `/app/events/${id}/video/backstage`);
  await look("video-main", `/app/events/${id}/video/main-stage`);
  await look("sp-teleprompter-anon", `/speaker/events/${id}/teleprompter`);
  const giveName = async (p: Page) => {
    const form = p.getByTestId("guest-identity-form");
    if (!(await form.count())) return;
    await p.getByTestId("guest-name").fill("TEST Speaker");
    await p.getByTestId("guest-company").fill("TEST Co").catch(() => undefined);
    await p.getByTestId("guest-identity-submit").click();
    await p.waitForTimeout(2500);
  };
  await look("sp-teleprompter", `/speaker/events/${id}/teleprompter`, giveName);
  await look("sp-techcheck", `/speaker/events/${id}/tech-check`, giveName);
  await look("sp-techcheck-ran", `/speaker/events/${id}/tech-check`, async (p) => {
    await giveName(p);
    for (const button of await p.getByTestId("speaker-tech-check").getByRole("button").all()) {
      const label = (await button.innerText().catch(() => "")).trim();
      if (/record my tech/i.test(label)) continue;
      await button.click({ timeout: 3000 }).catch(() => undefined);
      await p.waitForTimeout(1500);
    }
  });
  await look("sp-greenroom", `/speaker/events/${id}/green-room`, giveName);
  await look("sp-backstage", `/speaker/events/${id}/backstage`, giveName);
  await look("join-video", `/app/events/${id}/video/main-stage`, async (p) => {
    await p.getByRole("button", { name: /join video/i }).first().click({ timeout: 5000 }).catch(() => undefined);
    await p.waitForTimeout(6000);
  });

  // End one show from the owner screen, then see what the public and the owner are told.
  await look("end-show", `/crew/events/${made.ended || id}`, async (p) => {
    for (const d of await p.locator("details").all()) await d.evaluate((el) => { (el as HTMLDetailsElement).open = true; });
  });
  const endedId = made.later ? id : id;
  report.push({ name: "note", endedId });
  const ended = await (async () => {
    await page.goto(`/crew/events/${id}`);
    const button = page.getByRole("button", { name: /end (the )?show/i }).first();
    if (!(await button.count())) return "no end button";
    await button.click().catch(() => undefined);
    await page.waitForTimeout(1000);
    const confirm = page.getByRole("button", { name: /end|yes|confirm/i });
    const count = await confirm.count();
    if (count) await confirm.last().click().catch(() => undefined);
    await page.waitForTimeout(3000);
    return (await page.locator("body").innerText()).replace(/\n+/g, " / ").slice(0, 800);
  })();
  report.push({ name: "ended-result", ended });
  save();
  const slug = await (async () => { await page.goto("/app/events"); return id; })();
  await look("ended-owner", "/app/owner");
  await look("ended-public", `/events/${slug}`);
  await look("ended-replay", `/venue/${id}/replay`);
  await look("ended-stage", `/venue/${id}/stage`);
  await look("ended-register", `/events/${slug}/register`);
  await look("sample-replay", "/venue/event-summit/replay");
  save();
  await context.close();
});
