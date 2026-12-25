export function EventEndedState({ replayHref, hasReplay, sample = false }: { replayHref: string; hasReplay: boolean; sample?: boolean }) {
  const headline = hasReplay ? "The replay is ready to watch." : sample ? "This sample event has finished. There is no recording of it." : "This event has finished. No replay is posted for it.";
  const link = hasReplay ? { href: replayHref, label: "Open replay" } : sample ? { href: "/events/demo", label: "Look around the demo event" } : null;
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6" data-testid="event-ended" data-replay={hasReplay ? "posted" : "none"}>
      <p className="text-xs font-black uppercase tracking-[0.25em] text-brand-orange">Event ended</p>
      <h2 className="mt-2 text-2xl font-black text-slate-950">{headline}</h2>
      {link ? <a href={link.href} className="mt-5 inline-flex rounded-xl bg-slate-950 px-5 py-3 text-sm font-bold text-white">{link.label}</a> : null}
    </section>
  );
}
