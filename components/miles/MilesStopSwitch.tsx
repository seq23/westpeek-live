"use client";

import { useActionState } from "react";
import { setMilesStoppedAction } from "@/lib/actions/milesActions";

/** Anyone on shift can stop Miles's AI. Only the owner or signed-in staff can allow it again. */
export function MilesStopSwitch({ stopped, canAllow }: { stopped: boolean; canAllow: boolean }) {
  const [result, action, pending] = useActionState(setMilesStoppedAction, undefined);
  return (
    <form action={action} className="mt-4" data-testid="miles-stop-switch">
      <input type="hidden" name="stopped" value={stopped ? "no" : "yes"} />
      {stopped && !canAllow ? <p className="text-sm text-slate-700">Only the owner or signed-in staff can allow it again.</p> : (
        <button disabled={pending} className={`min-h-12 rounded-full px-5 text-sm font-semibold disabled:opacity-50 ${stopped ? "border border-slate-300 text-slate-950" : "bg-slate-950 text-white"}`} data-testid="miles-stop-button">{pending ? "Saving" : stopped ? "Allow Miles's AI again" : "Stop Miles's AI"}</button>
      )}
      {result ? <p role="status" className={`mt-3 text-sm ${result.ok ? "text-emerald-800" : "text-amber-900"}`} data-testid="miles-stop-result">{result.message}</p> : null}
    </form>
  );
}
