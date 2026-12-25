/** The page for a link that matches no event. `lead` says which kind of link the guest followed. */
export function EventNotFound({ lead }: { lead: string }) {
  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <section className="mx-auto max-w-2xl rounded-3xl border border-slate-200 bg-white p-8" data-testid="event-not-found">
        <p className="text-xs font-black uppercase tracking-[0.25em] text-brand-orange">Page not found</p>
        <h1 className="mt-3 text-3xl font-black text-slate-950">We can&apos;t find that event</h1>
        <p className="mt-3 text-slate-600">{`${lead} If you have an event code, you can enter it instead.`}</p>
        <a href="/join" className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-slate-950 px-5 py-3 text-sm font-bold text-white">Enter your event code</a>
      </section>
    </main>
  );
}
