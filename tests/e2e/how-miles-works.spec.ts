import { expect, test } from "./fixtures";
import { gotoAndAssert } from "./helpers/assertNoAppError";

/**
 * How Miles works on a phone, a small phone, a tablet and a desktop, light and dark: no sideways
 * scroll, every link and button at least 44px tall, and a picture of each kept for a person to read.
 */
const SIZES = [
  { width: 320, height: 700 },
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1280, height: 800 },
];

for (const scheme of ["light", "dark"] as const) {
  for (const size of SIZES) {
    test(`how Miles works fits ${size.width}px in ${scheme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: scheme });
      await gotoAndAssert(page, "/how-miles-works");
      await expect(page.getByRole("heading", { level: 1, name: "How Miles works" })).toBeVisible();
      await expect(page.getByRole("heading", { level: 2 })).toHaveCount(5);
      await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);

      const measured = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        small: Array.from(document.querySelectorAll<HTMLElement>("a[href], button"))
          .map((el) => ({ label: (el.getAttribute("aria-label") || el.textContent || "").trim(), box: el.getBoundingClientRect() }))
          .filter(({ box }) => box.width > 0 && box.height > 0 && box.height < 43.5)
          .map(({ label, box }) => `${label} ${Math.round(box.height)}px`),
      }));
      await page.screenshot({ path: `test-results/how-miles-shots/${size.width}-${scheme}.png`, fullPage: true });
      expect(measured.page).toBeLessThanOrEqual(size.width);
      expect(measured.small).toEqual([]);
    });
  }
}
