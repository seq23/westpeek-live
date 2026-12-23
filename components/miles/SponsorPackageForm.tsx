"use client";

import { useActionState } from "react";
import { saveSponsorPackageAction } from "@/lib/actions/milesActions";

export function SponsorPackageForm({ eventId, guestId, text }: { eventId: string; guestId: string; text: string }) {
  const [result, action, pending] = useActionState(saveSponsorPackageAction, undefined);
  return (
    <form action={action} className="mt-4 grid gap-2 border-t border-slate-200 pt-4" data-testid="sponsor-package-form">
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="guestId" value={guestId} />
      <label className="grid gap-1 text-sm font-semibold text-slate-800">What their signed terms include (no prices)
        <textarea name="text" defaultValue={text} maxLength={600} rows={3} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-normal" data-testid="sponsor-package-text" />
      </label>
      <p className="text-sm text-slate-600">Miles reads this back word for word when they tap &ldquo;What&rsquo;s in my package?&rdquo;. Left empty, he sends them to a person.</p>
      <div><button disabled={pending} className="min-h-11 rounded-full border border-slate-300 px-5 text-sm font-semibold text-slate-950 disabled:opacity-50" data-testid="sponsor-package-save">{pending ? "Saving" : "Save package"}</button></div>
      {result ? <p role="status" className={`text-sm ${result.ok ? "text-emerald-800" : "text-amber-900"}`} data-testid="sponsor-package-result">{result.message}</p> : null}
    </form>
  );
}
