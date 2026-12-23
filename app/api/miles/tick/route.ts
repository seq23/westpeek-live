import { NextResponse } from "next/server";
import { getEnv, getV5AccessCookieSecret } from "@/lib/env";
import { runReminders } from "@/services/miles/reminders";
import { TICK_HEADER, tickPassHolds } from "@/services/miles/tickAuth";

export const dynamic = "force-dynamic";

const HEADERS = { "cache-control": "no-store" };

/** The Worker's five-minute check (worker.ts, scheduled). Only the Worker can sign the pass. */
export async function POST(request: Request) {
  let allowed = false;
  try {
    allowed = await tickPassHolds(request.headers.get(TICK_HEADER), getV5AccessCookieSecret(getEnv()));
  } catch {
    // No secret on this deployment: nobody can hold a pass.
  }
  if (!allowed) return NextResponse.json({ ok: false }, { status: 404, headers: HEADERS });
  try {
    const { sent, failed } = await runReminders();
    return NextResponse.json({ ok: true, sent, failed }, { headers: HEADERS });
  } catch (error) {
    console.error(`NAMED STOP [MILES_CHECK_FAILED] ${error instanceof Error ? error.message : String(error)}`);
    return NextResponse.json({ ok: false }, { status: 500, headers: HEADERS });
  }
}
