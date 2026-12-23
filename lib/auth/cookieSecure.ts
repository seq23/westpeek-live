/**
 * The `secure` flag for every session cookie this app sets.
 *
 * On the live site (https) it is always true. The one exception is the CI browser walk
 * (.github/workflows/site-walk.yml), which serves the production build over plain http://localhost:
 * WebKit refuses a Secure cookie on http://localhost, so no WebKit walk could sign in. That job sets
 * WPL_WALK_HTTP_COOKIES=1; nothing on the live site, in the Worker or in any other workflow sets it.
 * Outside production (dev, tests) the flag stays off, as before.
 */
export function cookieSecure(env: Record<string, string | undefined> = process.env): boolean {
  if (env.NODE_ENV !== "production") return false;
  return env.WPL_WALK_HTTP_COOKIES !== "1";
}
