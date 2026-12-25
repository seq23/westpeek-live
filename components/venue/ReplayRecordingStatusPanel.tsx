/**
 * Crew only. No recording tool is wired (the operator manual says the same), so this says that. It
 * used to build a "requested" LiveKit egress job while rendering and list it, with a storage path,
 * although nothing had asked LiveKit for anything (25 Dec 2026).
 */
export function ReplayRecordingStatusPanel() {
  return (
    <section className="rounded-3xl bg-white p-6 text-brand-black" data-testid="replay-recording-status">
      <p className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-500">Recording</p>
      <h2 className="mt-2 text-2xl font-semibold">This show is not being recorded</h2>
      <p className="mt-2 text-sm text-slate-600">Recording is not connected, so no replay will appear on its own. Only you and the crew see this note.</p>
    </section>
  );
}
