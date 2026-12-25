export function EventEndedState({ replayHref, sampleWithoutReplay = false }: { replayHref: string; sampleWithoutReplay?: boolean }) {
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6">
      <p className="text-xs font-black uppercase tracking-[0.25em] text-brand-orange">Event ended</p>
      <h2 className="mt-2 text-2xl font-black text-slate-950">{sampleWithoutReplay ? "This sample event has finished. There is no recording of it." : "Replay and recap are available when enabled."}</h2>
      <a href={sampleWithoutReplay ? "/events/demo" : replayHref} className="mt-5 inline-flex rounded-xl bg-slate-950 px-5 py-3 text-sm font-bold text-white">{sampleWithoutReplay ? "Look around the demo event" : "Open replay center"}</a>
    </section>
  );
}
