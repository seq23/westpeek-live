import { expect, test } from "@playwright/test";
import { requiredDay1Default } from "./helpers/day1AccessDefaults";
import { isDeployedBrowserRun, loginAsOperator } from "./helpers/roleJourney";

// A guest mistypes the link on a flyer, on their phone, minutes before the show. Against the
// production build: the answer is a real 404 with a page that offers the event-code door, and a
// link that does match an event still answers 200.

const SHOTS = "artifacts/unknown-event-404";
const PAGES = ["", "/agenda", "/register", "/speakers", "/sponsors"];
const VENUE_PAGES = ["/lobby", "/stage", "/sessions", "/sessions/session-main", "/breakouts", "/expo", "/expo/booth-clarity", "/help", "/networking", "/people", "/replay", "/run-of-show"];
const ROLE_PAGES = [
  (id: string) => `/speaker/events/${id}`,
  (id: string) => `/speaker/events/${id}/green-room`,
  (id: string) => `/sponsor/events/${id}`,
  (id: string) => `/crew/events/${id}`,
  (id: string) => `/client/acme/events/${id}`,
  (id: string) => `/app/events/${id}`,
  (id: string) => `/app/events/${id}/producer`,
  (id: string) => `/admin/testing/${id}`,
];

test("an unknown event link answers 404 and a known one answers 200", async ({ request }) => {
  expect((await request.get("/events/constructor")).status()).toBe(404);
  for (const child of PAGES) {
    const unknown = await request.get(`/events/not-a-real-event${child}`);
    const known = await request.get(`/events/demo${child}`);
    console.log(`/events/not-a-real-event${child} -> ${unknown.status()}   /events/demo${child} -> ${known.status()}`);
    expect(unknown.status()).toBe(404);
    expect(known.status()).toBe(200);
  }
});

test("an unknown venue link answers 404 on every page, and a demo event opens them all", async ({ request }) => {
  // The bare address used to redirect to a lobby that welcomed you to whatever you had typed.
  for (const typed of ["zzz-not-real", "constructor"]) {
    expect((await request.get(`/venue/${typed}`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await request.get(`/venue/${typed}/lobby`)).status()).toBe(404);
  }
  for (const child of VENUE_PAGES) {
    const unknown = await request.get(`/venue/zzz-not-real${child}`, { maxRedirects: 0 });
    const known = await request.get(`/venue/demo${child}`, { maxRedirects: 0 });
    console.log(`/venue/zzz-not-real${child} -> ${unknown.status()}   /venue/demo${child} -> ${known.status()}`);
    expect(unknown.status()).toBe(404);
    expect(known.status()).toBe(200);
  }
  for (const id of ["event-webinar", "event-demo-day", "event-expo", "event-workshop"]) {
    expect((await request.get(`/venue/${id}/lobby`)).status()).toBe(200);
  }
});

test("behind sign-in, an unknown event is a 404 too, and a demo event still opens", async ({ page }) => {
  test.skip(isDeployedBrowserRun(), "needs the local gate password");
  test.setTimeout(120_000);
  // The owner may open every area. An operator is turned back at the speaker, sponsor and client gates, as before.
  await page.goto("/production-access/owner");
  await page.getByLabel(/owner master password/i).fill(process.env.E2E_OWNER_PASSWORD || process.env.OWNER_MASTER_ACCESS_PASSWORD || requiredDay1Default("OWNER_MASTER_ACCESS_PASSWORD"));
  await page.getByRole("button", { name: /enter owner workspace/i }).click();
  await page.waitForURL(/\/app/, { timeout: 15_000 });
  for (const address of ROLE_PAGES) {
    const unknown = (await page.goto(address("zzz-not-real")))!;
    await expect(page.getByRole("heading", { name: "We can't find that event" })).toBeVisible();
    const known = await page.request.get(address("demo"));
    console.log(`${address("zzz-not-real")} -> ${unknown.status()}   ${address("demo")} -> ${known.status()}`);
    expect(unknown.status()).toBe(404);
    expect(known.status()).toBe(200);
    expect(known.url()).not.toContain("/production-access/");
  }
});

test("a new event opens by its id and by its join code", async ({ page, request }) => {
  test.skip(isDeployedBrowserRun(), "local runtime-store journey; it creates an event");
  test.setTimeout(120_000);
  await loginAsOperator(page, "/app/events/new");
  await page.getByTestId("when-now").check();
  await page.locator('[name="name"]').fill(`Flyer Night ${Date.now()}`);
  await page.getByTestId("create-event-submit").click();
  await expect(page).toHaveURL(/\/venue\/[a-z0-9-]+\/lobby\?created=1/);
  const eventId = new URL(page.url()).pathname.split("/")[2];
  await page.goto(`/app/events/${eventId}/access`);
  const joinCode = (await page.getByTestId("access-join-code").innerText()).trim();
  for (const typed of [eventId, joinCode, joinCode.replace("-", "").toLowerCase()]) {
    const lobby = await request.get(`/venue/${typed}/lobby`);
    expect(lobby.status()).toBe(200);
    expect(new URL(lobby.url()).pathname).toContain(`/venue/${eventId}`);
  }
});

for (const [name, address] of [["not-found", "/events/not-a-real-event"], ["venue-not-found", "/venue/zzz-not-real"]]) {
  for (const width of [320, 390]) {
    for (const scheme of ["light", "dark"] as const) {
      test(`the ${name} page at ${width} px, ${scheme}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 740 });
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        // The browser logs the page's own 404 status; anything else in the console is a fault.
        page.on("console", (message) => message.type() === "error" && !message.text().includes("status of 404") && errors.push(message.text()));
        await page.emulateMedia({ colorScheme: scheme });
        const response = await page.goto(address);
        expect(response?.status()).toBe(404);
        await expect(page.getByRole("heading", { name: "We can't find that event" })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        const door = page.getByRole("link", { name: "Enter your event code" });
        expect((await door.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await page.screenshot({ path: `${SHOTS}/${name}-${width}-${scheme}.png`, fullPage: true });
        await door.click();
        await expect(page).toHaveURL(/\/join$/);
        await expect(page.getByRole("heading", { name: "Join your event" })).toBeVisible();
        expect(errors).toEqual([]);
      });
    }
  }
}
