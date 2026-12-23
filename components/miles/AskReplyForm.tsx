"use client";

import { useActionState } from "react";
import { answerAskAction } from "@/lib/actions/milesActions";

/** `askName`: the workspace is a shared door, so the person answering says who they are. */
export function AskReplyForm({ eventId, ticketId, askName }: { eventId: string; ticketId: string; askName: boolean }) {
  const [result, action, pending] = useActionState(answerAskAction, undefined);
  return (
    <form action={action} className="mt-3 grid gap-2" data-testid="ask-reply-form">
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="ticketId" value={ticketId} />
      <label className="grid gap-1 text-sm font-semibold text-slate-800">Your answer (they see it as yours)
        <textarea name="reply" required maxLength={1000} rows={2} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-normal" data-testid="ask-reply" />
      </label>
      <div className="flex flex-wrap items-end gap-2">
        {askName ? <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-800">Your name<input name="repliedBy" required maxLength={60} autoComplete="given-name" className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-normal" data-testid="ask-replied-by" /></label> : null}
        <button disabled={pending} className="min-h-11 rounded-full bg-slate-950 px-5 text-sm font-semibold text-white disabled:opacity-50" data-testid="ask-reply-send">{pending ? "Sending" : "Send answer"}</button>
      </div>
      {result ? <p role="status" className={`text-sm ${result.ok ? "text-emerald-800" : "text-amber-900"}`} data-testid="ask-reply-result">{result.message}</p> : null}
    </form>
  );
}
