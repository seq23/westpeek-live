import { NextResponse } from "next/server";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";

export const dynamic = "force-dynamic";

const ALERT_ID = /^alert-[0-9a-f-]{36}$/;

/**
 * The phone's service worker says "shown" the moment an alert is on the screen. The alert's random
 * id travels only inside the encrypted push, so knowing it is the proof of receipt. It can stamp one
 * time once and nothing else.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => undefined)) as { id?: unknown } | undefined;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!ALERT_ID.test(id)) return NextResponse.json({ ok: false }, { status: 400 });
  try {
    return (await getRuntimeStore().markMilesAlertShown(id, new Date().toISOString())) ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false }, { status: 404 });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
