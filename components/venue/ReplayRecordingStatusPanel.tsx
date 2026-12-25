/**
 * Crew only. The app starts no recording (the operator manual says the same), so this says that and
 * no more: the Cloudflare Stream backup input records on its own, so it never says the show is not
 * recorded at all. It used to build a "requested" LiveKit egress job while rendering and list it, with a storage path,
 * although nothing had asked LiveKit for anything (25 Dec 2026).
 */
export function ReplayRecordingStatusPanel() {
  return (
    <section className="rounded-3xl bg-white p-6 text-brand-black" data-testid="replay-recording-status">
      <p className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-500">Recording</p>
      <h2 className="mt-2 text-2xl font-semibold">This app is not recording the show</h2>
      <p className="mt-2 text-sm text-slate-600">No replay will appear here on its own. If the show ran on the backup video input, a copy may be on Cloudflare Stream. Only you and the crew see this note.</p>
    </section>
  );
}
