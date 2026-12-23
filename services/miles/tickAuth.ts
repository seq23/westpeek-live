import { hmacSha256Base64Url } from "../../lib/security/portableCrypto";

/**
 * How the Worker's five-minute check calls the app: a signed, two-minute pass, so nobody outside can
 * run it. The check itself is safe to repeat; this only keeps strangers from spending our time.
 * Relative import: worker.ts is bundled by wrangler, not by Next.
 */
export const TICK_PATH = "/api/miles/tick";
export const TICK_HEADER = "x-miles-tick";
const VALID_MS = 120_000;

const sign = (at: string, secret: string) => hmacSha256Base64Url(`miles-tick|v1|${at}`, secret);

export async function tickPass(secret: string, now = Date.now()): Promise<string> {
  return `${now}.${await sign(String(now), secret)}`;
}

export async function tickPassHolds(pass: string | null, secret: string, now = Date.now()): Promise<boolean> {
  const [at, mac, extra] = String(pass || "").split(".");
  if (!mac || extra !== undefined || !/^\d{13}$/.test(at) || Math.abs(now - Number(at)) > VALID_MS) return false;
  const expected = await sign(at, secret);
  if (expected.length !== mac.length) return false;
  let difference = 0;
  for (let index = 0; index < mac.length; index += 1) difference |= mac.charCodeAt(index) ^ expected.charCodeAt(index);
  return difference === 0;
}

interface App<Env> { fetch(request: Request, env: Env, ctx: unknown): Promise<Response> }

/** What the Worker's cron does: one signed knock on the app's own door. A failure is thrown by name, never swallowed. */
export async function callCheck<Env extends { V5_ACCESS_COOKIE_SECRET?: string }>(app: App<Env>, env: Env, ctx: unknown): Promise<void> {
  if (!env.V5_ACCESS_COOKIE_SECRET) throw new Error("NAMED STOP [SECRET_MISSING] V5_ACCESS_COOKIE_SECRET");
  const request = new Request(`https://westpeek.live${TICK_PATH}`, { method: "POST", headers: { [TICK_HEADER]: await tickPass(env.V5_ACCESS_COOKIE_SECRET) } });
  const response = await app.fetch(request, env, ctx);
  if (!response.ok) throw new Error(`NAMED STOP [MILES_CHECK_FAILED] the check answered ${response.status}`);
}
