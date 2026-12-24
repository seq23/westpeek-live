import { ReturningAttendeeForm } from "@/components/venue/ReturningAttendeeForm";
import type { ReturnLinkState } from "@/lib/security/returnLink";

const WORDS: Record<Exclude<ReturnLinkState, "open">, { heading: string; help: string }> = {
  used: { heading: "That link has already been used", help: "Each link works once. Type your email and we will send a new one." },
  expired: { heading: "That link has expired", help: "A link lasts 15 minutes. Type your email and we will send a new one." },
  unchecked: { heading: "We could not check that link just now", help: "Wait a minute and open it again from your email. Or type your email and we will send a new one." },
  bad: { heading: "That link did not work", help: "Open it again from your email. Or type your email and we will send a new one." },
};

/**
 * Where an emailed return link lands. A good one asks for one tap, so a mail scanner that opens the
 * link first cannot use it up. A refused one says why and offers a new one.
 */
export function ReturnLinkNotice({ state, eventId, slug }: { state: ReturnLinkState; eventId: string; slug: string }) {
  if (state === "open") {
    return (
      <form method="post" action="/api/attendee-return" className="rounded-2xl border border-slate-200 bg-white p-4" data-testid="return-link-open">
        <input type="hidden" name="eventId" value={eventId} />
        <p className="text-sm font-semibold text-slate-900">Welcome back</p>
        <p className="mt-1 text-sm text-slate-600">One tap brings your registration to this device.</p>
        <button type="submit" className="mt-3 min-h-11 w-full rounded-xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white sm:w-auto" data-testid="return-link-confirm">Bring my registration here</button>
      </form>
    );
  }
  return (
    <div data-testid={`return-link-${state}`}>
      <ReturningAttendeeForm eventId={eventId} slug={slug} heading={WORDS[state].heading} help={WORDS[state].help} testId="return-link-form" />
    </div>
  );
}
