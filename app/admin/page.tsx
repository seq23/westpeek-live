import { redirect } from "next/navigation";

/**
 * westpeek.live/admin answered 404 to a signed-in owner: there were pages under /admin and none at
 * it. The workspace is /app. A signed-out visitor never gets here: the middleware sends them to sign in.
 */
export default function AdminHome(): never {
  redirect("/app");
}
