export function StagePreStreamCard({ status = "Stage is getting ready. Live stream will begin shortly.", sample = false }: { status?: string; sample?: boolean }) {
  return (
    <div className="wpl-as-authored flex aspect-video items-center justify-center rounded-3xl border border-white/10 bg-slate-900 p-8 text-center text-white">
      <div className="max-w-lg">
        <div className={`mx-auto h-3 w-3 rounded-full bg-brand-orange ${sample ? "" : "animate-ping"}`} />
        <p className="mt-6 text-xs font-black uppercase tracking-[0.3em] text-brand-orange">{sample ? "Sample event" : "Pre-stream"}</p>
        <h2 className="mt-3 text-3xl font-black">{sample ? "No live video here." : "Stage is getting ready."}</h2>
        <p className="mt-3 text-sm leading-6 text-slate-300">{sample ? "On a real show day your stream plays in this space." : status}</p>
      </div>
    </div>
  );
}
