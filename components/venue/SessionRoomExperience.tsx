import type { VirtualVenueModel, VirtualVenueSession } from "@/types/virtualVenue";
import { LiveKitVideoSurface } from "./LiveKitVideoSurface";

export function SessionRoomExperience({ model, session }: { model: VirtualVenueModel; session: VirtualVenueSession }) {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1.4fr_0.8fr]">
      <section className="rounded-3xl bg-white p-5">
        <LiveKitVideoSurface stageHref={`/venue/${model.eventId}/stage`} />
        <h2 className="mt-5 text-2xl font-semibold">{session.title}</h2>
        <p className="mt-2 text-slate-600">{session.description}</p>
        <p className="mt-3 text-sm text-slate-500">Speakers: {session.speakerNames.join(", ") || "Event team"}</p>
      </section>
      <aside className="space-y-4">
        <section className="rounded-3xl bg-white p-5" data-testid="session-questions">
          <h3 className="font-semibold">Questions</h3>
          <p className="mt-2 text-sm text-slate-600">Have a question about this session? Open Help and tap Talk to a person. It goes to the event team.</p>
          <a href={`/venue/${model.eventId}/help`} className="mt-3 flex min-h-11 items-center justify-center rounded-xl border-2 border-slate-900 px-4 text-sm font-semibold text-slate-950">Open Help</a>
        </section>
        <a href={`/venue/${model.eventId}/lobby`} className="block rounded-xl bg-slate-950 px-4 py-3 text-center text-sm font-semibold text-white">Back to lobby</a>
      </aside>
    </div>
  );
}
