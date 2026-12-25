/** Sessions and booths have no video of their own: say so plainly, and point at the stage for a session. */
export function LiveKitVideoSurface({ stageHref }: { stageHref?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4" data-testid="venue-no-video">
      <p className="text-sm text-slate-700">{stageHref ? "No video on this page. The live show plays on the stage." : "This booth has no video."}</p>
      {stageHref ? <a href={stageHref} className="mt-3 flex min-h-11 items-center justify-center rounded-xl bg-slate-950 px-4 text-sm font-semibold text-white">Go to the stage</a> : null}
    </div>
  );
}
