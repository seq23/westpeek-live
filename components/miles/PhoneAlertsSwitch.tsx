"use client";

import { useEffect, useState } from "react";
import { phoneAlertKeyAction, testPhoneAlertAction, turnOffPhoneAlertsAction, turnOnPhoneAlertsAction, type FormResult } from "@/lib/actions/milesActions";

type State = "checking" | "unsupported" | "add_to_home" | "blocked" | "off" | "on";
const WORKER = "/miles-alerts-sw.js";

function toBytes(base64Url: string) {
  const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4)), (char) => char.charCodeAt(0));
}

/** An iPhone only takes alerts for a site opened from its Home Screen (iOS 16.4 and later). */
function iphoneInBrowser() {
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return apple && !window.matchMedia("(display-mode: standalone)").matches;
}

function deviceLabel() {
  const agent = navigator.userAgent;
  if (/iPhone/.test(agent)) return "iPhone";
  if (/Android/.test(agent)) return "Android phone";
  if (/Mac/.test(agent)) return navigator.maxTouchPoints > 1 ? "iPad" : "Mac";
  return /Windows/.test(agent) ? "Windows computer" : "This device";
}

export function PhoneAlertsSwitch() {
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<FormResult>();

  useEffect(() => {
    (async () => {
      if (iphoneInBrowser()) return setState("add_to_home");
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState("unsupported");
      if (Notification.permission === "denied") return setState("blocked");
      const registration = await navigator.serviceWorker.getRegistration("/");
      setState((await registration?.pushManager.getSubscription()) ? "on" : "off");
    })().catch(() => setState("off"));
  }, []);

  async function run(work: () => Promise<FormResult>) {
    setBusy(true);
    setResult(undefined);
    try { setResult(await work()); } catch { setResult({ ok: false, message: "That did not work. Check your connection and try again." }); }
    setBusy(false);
  }

  const turnOn = () => run(async () => {
    // Asked first, inside the tap: a phone ignores a permission request that comes later.
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      if (permission === "denied") setState("blocked");
      return { ok: false, message: "This phone did not allow alerts." };
    }
    const key = await phoneAlertKeyAction();
    if (!key.ok) return { ok: false, message: key.error };
    await navigator.serviceWorker.register(WORKER, { scope: "/" });
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key.publicKey) });
    const json = subscription.toJSON();
    const saved = await turnOnPhoneAlertsAction({ endpoint: subscription.endpoint, p256dh: json.keys?.p256dh || "", auth: json.keys?.auth || "", label: deviceLabel() });
    // Never "on" here and unknown to the server: undo it, so the button tells the truth.
    if (!saved.ok) await subscription.unsubscribe().catch(() => undefined);
    setState(saved.ok ? "on" : "off");
    return saved;
  });

  const turnOff = () => run(async () => {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) {
      const saved = await turnOffPhoneAlertsAction(subscription.endpoint);
      if (!saved.ok) return saved;
      await subscription.unsubscribe().catch(() => undefined);
    }
    setState("off");
    return { ok: true, message: "Alerts are off for this phone." };
  });

  return (
    <div data-testid="phone-alerts-switch" data-state={state}>
      {state === "add_to_home" ? (
        <ol className="list-decimal space-y-1 pl-5 text-sm leading-6 text-slate-700" data-testid="phone-alerts-iphone">
          <li>In Safari, tap Share, then Add to Home Screen.</li>
          <li>Open West Peek Live from your Home Screen and sign in if it asks.</li>
          <li>Come back to Settings and tap Turn on alerts.</li>
        </ol>
      ) : null}
      {state === "unsupported" ? <p className="text-sm text-slate-700">This browser cannot take alerts. Use Safari on iPhone, or Chrome on Android.</p> : null}
      {state === "blocked" ? <p className="text-sm text-slate-700">Alerts are blocked for this site on this phone. Allow notifications for westpeek.live in the phone&rsquo;s settings, then reload.</p> : null}
      {state === "off" ? <button type="button" disabled={busy} onClick={turnOn} className="min-h-12 rounded-full bg-slate-950 px-5 text-sm font-semibold text-white disabled:opacity-50" data-testid="phone-alerts-on">{busy ? "Turning on" : "Turn on alerts on this phone"}</button> : null}
      {state === "on" ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => run(testPhoneAlertAction)} className="min-h-12 rounded-full bg-slate-950 px-5 text-sm font-semibold text-white disabled:opacity-50" data-testid="phone-alerts-test">Send a test alert</button>
          <button type="button" disabled={busy} onClick={turnOff} className="min-h-12 rounded-full border border-slate-300 px-5 text-sm font-semibold text-slate-950 disabled:opacity-50" data-testid="phone-alerts-off">Turn off on this phone</button>
        </div>
      ) : null}
      {result ? <p role="status" className={`mt-3 text-sm ${result.ok ? "text-emerald-800" : "text-amber-900"}`} data-testid="phone-alerts-result">{result.message}</p> : null}
    </div>
  );
}
