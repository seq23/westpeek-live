import { getAgencySettings } from "@/services/agencies/agencySettingsService";
import { listActivePhones } from "@/services/miles/alerts";
import { OWNER_NAMES } from "@/services/miles/handoff";
import type { MilesAskOwner } from "@/types/miles";
import type { AgencyMemberEntry } from "@/types/runtimeEvent";

type Person = Exclude<MilesAskOwner, "host">;

/** The team-list member whose first name is the owner's, with a usable address; none written in this repo. */
export function memberFor(members: Pick<AgencyMemberEntry, "name" | "email">[], owner: Person) {
  return members.find((item) => item.name.trim().toLowerCase().split(/\s+/)[0] === owner && item.email.includes("@"));
}

export type OwnerGap = { owner: Person; message: string };

/**
 * Who a hand-off cannot reach. Sequoia is told by email only; Scooter by email and phone alert. An
 * owner with no address (and, for Scooter, no phone with alerts on) hears nothing, yet the asker has
 * already been told that person will answer, so the crew has to see it before an event, not after.
 * `phones` is undefined when the phone list could not be read: then Scooter is not judged on it.
 */
export function ownerGaps(members: Pick<AgencyMemberEntry, "name" | "email">[], phones: number | undefined): OwnerGap[] {
  const gaps: OwnerGap[] = [];
  if (!memberFor(members, "sequoia")) {
    gaps.push({ owner: "sequoia", message: `${OWNER_NAMES.sequoia} has no email on the team list in Settings, so every ask that belongs to her (legal, press, recordings, and sponsors on West Peek's own events) reaches nobody.` });
  }
  if (!memberFor(members, "scooter") && phones === 0) {
    gaps.push({ owner: "scooter", message: `${OWNER_NAMES.scooter} has no email on the team list in Settings and no phone has alerts on, so every client ask that belongs to him reaches nobody.` });
  }
  return gaps;
}

/** Same, read from the store. A store that fails is "could not check", never "all fine". */
export async function readOwnerGaps(): Promise<OwnerGap[] | undefined> {
  try {
    const [{ members }, phones] = await Promise.all([getAgencySettings(), listActivePhones().then((list) => list.length).catch(() => undefined)]);
    return ownerGaps(members, phones);
  } catch {
    return undefined;
  }
}
