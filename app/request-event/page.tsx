import Link from "next/link";
import { HouseLogo } from "@/components/brand/HouseLogo";
import { requestEventProduction } from "@/lib/actions/requestEventActions";
import { BUDGET_RANGES } from "@/types/eventRequest";
import { LinkFreeInput } from "@/components/forms/LinkFreeInput";
import { SubmitOnce } from "@/components/forms/SubmitOnce";
import { isLinkFreeField, LINK_FREE_LINES } from "@/lib/forms/linkFreeField";
import { TurnstileWidget } from "@/components/security/TurnstileWidget";
import { turnstileSiteKey } from "@/lib/security/turnstile";

const fields = [
  ["name", "Name", "Your name"],
  ["email", "Email", "you@example.com"],
  ["company", "Company", "Company or team"],
  ["eventType", "Event type", "Webinar, summit, workshop, demo day"],
  ["eventDate", "Target date", "Known date or timing window"],
  ["audienceSize", "Expected audience size", "50, 500, 5,000..."],
  ["livestreamNeeds", "Livestream needs", "Main stage, backstage, recording, replay"],
  ["networkingNeeds", "Networking / breakout needs", "Speed networking, breakouts, VIP rooms"],
  ["sponsorExpoNeeds", "Sponsor / expo needs", "Booths, lead capture, sponsor reporting"],
  ["speakerCount", "Speaker count", "Number of speakers/panelists"],
  ["supportLevel", "Support level", "Full production, day-of support, platform only"],
] as const;

/**
 * The receipt, on its own. Until 26 Sep 2026 "received" was a one-line green banner above the same
 * empty form the visitor had just filled in; on a phone the banner sat above the fold-height form
 * and a real prospect read it as "nothing happened". The form is not rendered on this branch at
 * all — a receipt that shows a form to fill in is not a receipt.
 */
function RequestReceived() {
  return (
    <div data-testid="request-event-received" className="mt-8">
      <div className="flex items-start gap-4 rounded-[1.75rem] border border-brand-line bg-brand-ash p-5 sm:p-6">
        <span aria-hidden="true" className="mt-0.5 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-orange text-white">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5 10 17.5 19 7" />
          </svg>
        </span>
        <div>
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">Your request is in.</h1>
          <p className="mt-3 text-base leading-7 text-brand-black">West Peek Live reviews it and comes back with a scope and a price — usually within two business days.</p>
        </div>
      </div>
      <div className="mt-6 rounded-[1.75rem] border border-brand-line p-5 sm:p-6">
        <p className="text-xs font-black uppercase tracking-[0.35em] text-brand-orange">What to expect</p>
        <ul className="mt-3 grid gap-2 text-sm leading-6 text-brand-muted">
          <li>An email from West Peek Live, sent to the address you gave us.</li>
          <li>Reply to it with anything you forgot — the reply-to is monitored.</li>
          <li>Nothing is owed until you have a scope and a price in hand.</li>
        </ul>
      </div>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link href="/request-event" className="rounded-full bg-brand-black px-6 py-3 text-center text-sm font-bold text-white">Submit another request</Link>
        <Link href="/" className="rounded-full border border-brand-line px-6 py-3 text-center text-sm font-bold text-brand-black">Back to West Peek home</Link>
      </div>
    </div>
  );
}

export default async function RequestEventPage({ searchParams }: { searchParams?: Promise<{ status?: string; field?: string }> }) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const status = resolvedSearchParams?.status;
  /*
    "received" is reachable only when requestEventProduction confirmed a
    durable destination — a stored intake row, or a notification the real
    provider reported as sent. It used to be unconditional, which meant a
    request that reached nothing still told the visitor it had arrived.
  */
  const received = status === "received";
  const linkField = resolvedSearchParams?.field;
  return (
    <main className="min-h-screen bg-brand-ash px-5 py-10 text-brand-black sm:px-8 lg:px-12">
      <section className="mx-auto max-w-3xl rounded-[2rem] border border-brand-line bg-white p-6 shadow-brand sm:p-10">
        <HouseLogo size="md" />
        <p className="mt-6 text-xs font-black uppercase tracking-[0.35em] text-brand-orange">Plan an Event</p>
        {received ? (
          <RequestReceived />
        ) : (
          <>
            <h1 className="mt-3 text-4xl font-black tracking-tight">Request Event production support.</h1>
            <p className="mt-4 text-sm leading-6 text-brand-muted">This is the public planning front door. It does not create an admin account, unlock the producer workspace, or expose self-serve billing. We use it to scope your event before opening production operations.</p>
            {status === "missing" ? <p className="mt-5 rounded-2xl bg-amber-50 p-4 text-sm font-bold text-amber-800">Name, a valid email and a budget range are required.</p> : null}
            {status === "link" && isLinkFreeField(linkField) ? <p className="mt-5 rounded-2xl bg-amber-50 p-4 text-sm font-bold text-amber-800" data-testid="request-event-link-refused">{LINK_FREE_LINES[linkField]}, so nothing was sent. A link is fine in the notes.</p> : null}
            {status === "check" ? <p className="mt-5 rounded-2xl bg-amber-50 p-4 text-sm font-bold text-amber-800">The security check did not go through, so nothing was sent. Please submit the form again.</p> : null}
            {status === "busy" || status === "paused" ? (
              <div className="mt-5 rounded-2xl bg-amber-50 p-4 text-sm font-bold text-amber-800">
                <p>{status === "busy" ? "We have had too many requests from here today, so this one was not sent." : "A safety check is not answering just now, so this request was not sent."}</p>
                <p className="mt-2 font-normal">Please email <a className="font-bold underline" href="mailto:scooter@westpeek.ventures?subject=Event%20production%20request">scooter@westpeek.ventures</a> with your event type, target date, expected audience size and speaker count, and we will pick it up from there.</p>
              </div>
            ) : null}
            {status === "failed" ? (
              <div className="mt-5 rounded-2xl bg-rose-50 p-4 text-sm font-bold text-rose-800">
                <p>We could not save your request, so it has not reached us. Nothing was recorded.</p>
                <p className="mt-2 font-normal">Please email <a className="font-bold underline" href="mailto:scooter@westpeek.ventures?subject=Event%20production%20request">scooter@westpeek.ventures</a> with your event type, target date, expected audience size and speaker count, and we will pick it up from there. Sorry — this one is on us.</p>
              </div>
            ) : null}
            <form action={requestEventProduction} className="mt-8 grid gap-5">
              {fields.map(([name, label, placeholder]) => (
                <div key={name}>
                  <label htmlFor={name} className="text-sm font-black">{label}{name === "name" || name === "email" ? <span className="text-brand-orange"> *</span> : null}</label>
                  {isLinkFreeField(name) ? (
                    <LinkFreeInput field={name} id={name} name={name} type="text" required={name === "name"} placeholder={placeholder} className="mt-2 min-h-12 w-full rounded-full border border-brand-line px-5 text-sm" />
                  ) : (
                    <input id={name} name={name} type={name === "email" ? "email" : "text"} required={name === "email"} placeholder={placeholder} className="mt-2 min-h-12 w-full rounded-full border border-brand-line px-5 text-sm" />
                  )}
                </div>
              ))}
              {/*
                Budget is a required BAND, not a number. A visitor asked to type a figure either guesses
                low or abandons the form, and West Peek cannot price a request it has no band for.
                "Not sure yet" is a real answer and is one of the options.
              */}
              <div>
                <label htmlFor="budgetRange" className="text-sm font-black">Budget<span className="text-brand-orange"> *</span></label>
                <select id="budgetRange" name="budgetRange" required defaultValue="" data-testid="request-event-budget" className="mt-2 min-h-12 w-full rounded-full border border-brand-line bg-white px-5 text-sm">
                  <option value="" disabled>Choose a range</option>
                  {BUDGET_RANGES.map((range) => <option key={range.value} value={range.value}>{range.label}</option>)}
                </select>
                <p className="mt-2 text-xs text-brand-muted">A range is enough. We come back with a price and a scope before anything is owed.</p>
              </div>
              <div>
                <label htmlFor="notes" className="text-sm font-black">Notes</label>
                <textarea id="notes" name="notes" rows={5} placeholder="Anything else producers should know before scoping the event." className="mt-2 w-full rounded-3xl border border-brand-line px-5 py-4 text-sm" />
              </div>
              <TurnstileWidget siteKey={turnstileSiteKey()} action="request_event" />
              <SubmitOnce className="rounded-full bg-brand-black px-6 py-3 text-sm font-bold text-white">Submit event request</SubmitOnce>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
