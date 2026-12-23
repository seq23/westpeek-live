// The Worker entry (wrangler.jsonc "main"). One path is answered before OpenNext: the signed upload,
// because OpenNext reads a request body into memory before any Next route runs, and an upload must be
// piped straight into R2 instead. Everything else goes to the OpenNext worker unchanged. The
// cron trigger goes there too, as a signed request, so the check runs with the app's own bindings.
// @ts-ignore -- built by `opennextjs-cloudflare build` before wrangler bundles this file
import { default as openNextWorker } from "./.open-next/worker.js";
import { handleAssetUpload } from "./services/assets/assetUploadHandler";
import { TICK_HEADER, TICK_PATH, tickPass } from "./services/miles/tickAuth";
import type { R2BucketLike } from "./lib/d1/binding";

type Env = { ASSETS_BUCKET?: R2BucketLike; V5_ACCESS_COOKIE_SECRET?: string } & Record<string, unknown>;

export default {
  async fetch(request: Request, env: Env, ctx: unknown) {
    if (new URL(request.url).pathname === "/api/assets/upload") {
      if (!env.V5_ACCESS_COOKIE_SECRET) return Response.json({ ok: false, error: "Uploads are not set up on this deployment (V5_ACCESS_COOKIE_SECRET)." }, { status: 503 });
      return handleAssetUpload(request, { bucket: env.ASSETS_BUCKET, secret: env.V5_ACCESS_COOKIE_SECRET });
    }
    return openNextWorker.fetch(request, env, ctx);
  },

  /** Every five minutes: Miles's reminders and morning report. A throw marks the run failed in Cloudflare. */
  async scheduled(_controller: unknown, env: Env, ctx: unknown) {
    if (!env.V5_ACCESS_COOKIE_SECRET) throw new Error("NAMED STOP [SECRET_MISSING] V5_ACCESS_COOKIE_SECRET");
    const request = new Request(`https://westpeek.live${TICK_PATH}`, { method: "POST", headers: { [TICK_HEADER]: await tickPass(env.V5_ACCESS_COOKIE_SECRET) } });
    const response: Response = await openNextWorker.fetch(request, env, ctx);
    if (!response.ok) throw new Error(`NAMED STOP [MILES_CHECK_FAILED] the check answered ${response.status}`);
  },
};
