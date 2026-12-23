import { NextResponse } from "next/server";
import { assertNoDemoSecrets } from "@/lib/env/safeEnv";
import { verifyLiveKitWebhook } from "@/lib/video/livekitWebhookAuth";
import { applyStageStreamSignal } from "@/services/video/stageStreamStateService";

async function hmacSha256Hex(secret: string, body: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  return Array.from(new Uint8Array(signature)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i += 1) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

async function verifyHmacWebhook(body: string, signature: string | null) {
  const secret = process.env.LIVEKIT_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  try {
    assertNoDemoSecrets(process.env, ["LIVEKIT_WEBHOOK_SECRET"]);
  } catch {
    return false; // the published demo secret signs nothing in production
  }
  const expected = await hmacSha256Hex(secret, body);
  return timingSafeEqualText(expected, signature.replace(/^sha256=/, ""));
}

async function verifyWebhook(body: string, request: Request) {
  const hmacSignature = request.headers.get("x-livekit-signature") || request.headers.get("x-west-peek-live-signature");
  return (await verifyHmacWebhook(body, hmacSignature)) || (await verifyLiveKitWebhook(body, request.headers.get("authorization")));
}

function eventIdFromRoomName(roomName?: string) {
  if (!roomName) return "event-summit";
  if (roomName.endsWith("-main-stage")) return roomName.slice(0, -"-main-stage".length);
  return roomName.split(":")[0] || "event-summit";
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (!(await verifyWebhook(raw, request))) return NextResponse.json({ ok: false, error: "LiveKit webhook verification failed closed." }, { status: 401 });
  let event: { event?: string; ingressInfo?: { roomName?: string; ingressId?: string }; room?: { name?: string }; eventId?: string; stageId?: string };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid webhook JSON." }, { status: 400 });
  }
  const roomName = event.ingressInfo?.roomName || event.room?.name;
  const eventId = event.eventId || eventIdFromRoomName(roomName);
  const stageId = event.stageId || "main-stage";
  if (event.event === "ingress_started") {
    const state = await applyStageStreamSignal({ eventId, stageId, signal: "ingress_started", webhookEvent: "ingress_started", reason: "LiveKit webhook reported StreamYard ingress started." });
    return NextResponse.json({ ok: true, state });
  }
  if (event.event === "ingress_ended") {
    const state = await applyStageStreamSignal({ eventId, stageId, signal: "ingress_ended", webhookEvent: "ingress_ended", reason: "LiveKit webhook reported StreamYard ingress ended." });
    return NextResponse.json({ ok: true, state });
  }
  return NextResponse.json({ ok: true, ignored: true, event: event.event || "unknown" });
}
