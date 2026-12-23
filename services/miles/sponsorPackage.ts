import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";
import { saysMoney } from "@/services/miles/moneyGuard";
import type { SponsorPackageState } from "@/types/miles";
import { eventGuestStateKey } from "@/types/specialGuest";

/**
 * What one sponsor's signed terms include, typed in by the producer on the event's Sponsors page.
 * One row per sponsor per event, so Miles reads a sponsor their own package and nobody else's.
 * Miles only reads it; the one writer is a signed-in workspace person.
 */
export const MAX_PACKAGE_LENGTH = 600;

export async function getSponsorPackage(eventId: string, guestId: string): Promise<SponsorPackageState | undefined> {
  const record = await getRuntimeStore().getEventGuestState(eventGuestStateKey(eventId, "sponsor_package", guestId));
  return record?.state as SponsorPackageState | undefined;
}

export async function saveSponsorPackage(input: { eventId: string; guestId: string; text: string; updatedBy: string }, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const text = input.text.replace(/\s+/g, " ").trim().slice(0, MAX_PACKAGE_LENGTH);
  if (saysMoney(text)) return { ok: false, error: "Leave prices and discounts out: Miles reads this back word for word and never says a price." };
  const store = getRuntimeStore();
  const sponsor = await store.getSpecialGuestProfile(input.eventId, input.guestId);
  if (!sponsor || sponsor.role !== "sponsor") return { ok: false, error: "That sponsor is not on this event." };
  const updatedAt = now.toISOString();
  const state: SponsorPackageState = { text, updatedBy: input.updatedBy, updatedAt };
  await store.setEventGuestState({ key: eventGuestStateKey(input.eventId, "sponsor_package", input.guestId), eventId: input.eventId, kind: "sponsor_package", guestId: input.guestId, state, updatedAt });
  return { ok: true };
}
