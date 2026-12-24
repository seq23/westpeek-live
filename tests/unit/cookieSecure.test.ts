import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cookieSecure } from "@/lib/auth/cookieSecure";

describe("cookieSecure: the live site's cookies stay Secure", () => {
  it("is on in production with no walk flag", () => {
    expect(cookieSecure({ NODE_ENV: "production" })).toBe(true);
  });
  it("is off only for the CI walk (production build over http://localhost)", () => {
    expect(cookieSecure({ NODE_ENV: "production", WPL_WALK_HTTP_COOKIES: "1" })).toBe(false);
  });
  it("any other value of the flag keeps cookies Secure", () => {
    for (const value of ["", "0", "true", "yes", " 1"]) {
      expect(cookieSecure({ NODE_ENV: "production", WPL_WALK_HTTP_COOKIES: value }), `flag ${JSON.stringify(value)}`).toBe(true);
    }
  });
  it("is off outside production, as before", () => {
    expect(cookieSecure({ NODE_ENV: "development" })).toBe(false);
    expect(cookieSecure({})).toBe(false);
  });
  it("every session cookie asks the helper, never NODE_ENV directly", () => {
    const files = [
      "app/api/tier4/attendee-live-session/route.ts",
      "lib/auth/sessionCookie.ts",
      "lib/auth/productionAccess.ts",
      "services/attendees/attendeeSessionService.ts",
      "services/miles/asker.ts",
      "services/guests/guestIdentityService.ts",
    ];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, `${file} sets secure from cookieSecure()`).toContain("secure: cookieSecure()");
      expect(source, `${file} does not read NODE_ENV for secure`).not.toMatch(/secure:\s*process\.env\.NODE_ENV/);
    }
  });
});
