import { submitHelpRequestAction } from "@/lib/actions/venueRuntimeActions";
import { getCurrentAttendeeIdentity } from "@/services/attendees/attendeeSessionService";

const OUTCOME_LINES: Record<string, string> = {
  sent: "Sent. It is on the event team's list.",
  busy: "The team has a lot of asks right now, so this one did not send. Wait a minute and try again, or email info@westpeek.ventures.",
  failed: "That did not send. Please email info@westpeek.ventures.",
};

export async function HelpRequestForm({ eventId, topics, outcome }: { eventId: string; topics: string[]; outcome?: string }) {
  const identity = await getCurrentAttendeeIdentity(eventId).catch(() => undefined);
  return (
    <form action={submitHelpRequestAction} className="rounded-3xl bg-white p-6" data-testid="attendee-help-request-form">
      <input type="hidden" name="eventId" value={eventId} />
      <h3 className="text-xl font-semibold">Ask for help</h3>
      <p className="mt-2 text-sm text-slate-500">The event team sees what you send here.</p>
      {outcome && OUTCOME_LINES[outcome] ? <p role="status" data-testid={`help-request-${outcome}`} className="mt-3 rounded-xl border border-slate-300 p-3 text-sm font-semibold text-slate-900">{OUTCOME_LINES[outcome]}</p> : null}
      {identity ? <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">Requesting help as {identity.displayName} · {identity.company}</p> : <p className="mt-3 rounded-xl bg-slate-100 p-3 text-sm font-semibold text-slate-700">You are not registered here. Put your email in the message so the team can write to you.</p>}
      <div className="mt-4 grid gap-3">
        <select className="rounded-xl border border-slate-200 p-3" name="topic" aria-label="Topic" defaultValue={topics[0]}>
          {topics.map((topic) => <option key={topic} value={topic}>{topic}</option>)}
        </select>
        <input required className="rounded-xl border border-slate-200 p-3" name="subject" maxLength={120} placeholder="Subject" aria-label="Subject" />
        <textarea required className="rounded-xl border border-slate-200 p-3" name="message" maxLength={2000} placeholder="What do you need?" aria-label="Message" />
        <button className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white" type="submit">Send help request</button>
      </div>
    </form>
  );
}
