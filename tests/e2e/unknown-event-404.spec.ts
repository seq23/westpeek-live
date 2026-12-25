import { expect, test } from "@playwright/test";

// A guest mistypes the link on a flyer, on their phone, minutes before the show. Against the
// production build: the answer is a real 404 with a page that offers the event-code door, and a
// link that does match an event still answers 200.

const SHOTS = "artifacts/unknown-event-404";
const PAGES = ["", "/agenda", "/register", "/speakers", "/sponsors"];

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

for (const width of [320, 390]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`the not-found page at ${width} px, ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      // The browser logs the page's own 404 status; anything else in the console is a fault.
      page.on("console", (message) => message.type() === "error" && !message.text().includes("status of 404") && errors.push(message.text()));
      await page.emulateMedia({ colorScheme: scheme });
      const response = await page.goto("/events/not-a-real-event");
      expect(response?.status()).toBe(404);
      await expect(page.getByRole("heading", { name: "We can't find that event" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      const door = page.getByRole("link", { name: "Enter your event code" });
      expect((await door.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: `${SHOTS}/not-found-${width}-${scheme}.png`, fullPage: true });
      await door.click();
      await expect(page).toHaveURL(/\/join$/);
      await expect(page.getByRole("heading", { name: "Join your event" })).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
}
