/**
 * A submitter may mark their OWN submission as a check of the site. The deploy script does, on the
 * TEST it sends after every deploy, so the owner's lists show only people.
 *
 * The mark proves nothing and grants nothing: no limit, bot check or spam check is skipped, and the
 * sender gets the same answer as anybody. All it can do is put the sender's own new row away. It is
 * read only while that row is being created, from a field of the submitted form, never from the
 * address of a page: a link must not be able to hide what a visitor sends.
 */
export const SITE_CHECK_FIELD = "siteCheck";

/** The sender's own id for the run. Anything else is no mark at all. */
export function siteCheckRun(formData: FormData): string | undefined {
  const value = String(formData.get(SITE_CHECK_FIELD) || "").trim();
  return /^[A-Za-z0-9._-]{4,80}$/.test(value) ? value : undefined;
}

/** Where a registration made by a marked check keeps its run id, on its own new profile. */
export const SITE_CHECK_ANSWER = "_siteCheck";

/** A profile a marked check created: born revoked, so it is on no list of people. */
export function isSiteCheckProfile(profile: { status: string; extraAnswers?: Record<string, string> }) {
  return profile.status === "revoked" && Boolean(profile.extraAnswers?.[SITE_CHECK_ANSWER]);
}
