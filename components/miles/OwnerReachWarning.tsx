import { readOwnerGaps } from "@/services/miles/ownerReach";

/** Where the crew looks (the event Inbox and Settings): an owner a hand-off cannot reach, or that this could not be checked. */
export async function OwnerReachWarning() {
  const gaps = await readOwnerGaps();
  if (gaps && !gaps.length) return null;
  return (
    <div className="mt-3 space-y-2" data-testid="owner-reach-warning">
      {gaps ? gaps.map((gap) => (
        <p key={gap.owner} className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900" data-testid="owner-no-channel" data-owner={gap.owner}>
          {gap.message} <a href="/app/settings#team-list" className="font-semibold underline">Add the address</a>
        </p>
      )) : <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900" data-testid="owner-reach-unreadable">Could not check whether Sequoia and Scooter can be reached. Refresh in a moment.</p>}
    </div>
  );
}
