import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * next/link prefetches the page behind every link that scrolls into view. An /api/ route has no
 * page, so the prefetch asked the route for its RSC payload on every visit and a probe that answers
 * 503 when something is unhealthy showed up as a failed request (found by the site walk on
 * /app/capacity). A link to a JSON route is a plain <a>.
 */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(full).isDirectory() ? files(full) : /\.tsx$/.test(name) ? [full] : [];
  });
}

describe("links to API routes", () => {
  it("none is a next/link <Link>", () => {
    const all = [...files(join(process.cwd(), "components")), ...files(join(process.cwd(), "app"))];
    expect(all.length).toBeGreaterThan(100);
    const bad = all.filter((f) => /<Link\b[^>]*href=(?:"|\{`|\{")\/api\//s.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
});
