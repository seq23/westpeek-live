/**
 * What a return link came to, as the word the lobby is told. "expired" only for a signed link whose time
 * ran out: a store or key that is down is "unchecked", never a claim about the link.
 */
export type ReturnLinkState = "open" | "used" | "expired" | "unchecked" | "bad";

/** Holds the link between opening it and tapping the button, so it never sits in the lobby's URL. */
export const RETURN_LINK_COOKIE = "wpl_return_link";

export function returnLinkState(value: string | undefined): ReturnLinkState | undefined {
  return value === "open" || value === "used" || value === "expired" || value === "unchecked" || value === "bad" ? value : undefined;
}

export function refusedState(reason: string): ReturnLinkState {
  if (reason === "used" || reason === "expired") return reason;
  return reason === "store_down" || reason === "no_secret" ? "unchecked" : "bad";
}
