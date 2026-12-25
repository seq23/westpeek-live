/**
 * The short fields of a public form that must hold words and nothing else: a name, a company, a kind
 * of event, a job title. A scam that used /request-event put its text and a web link in the NAME
 * field (December 2026), where it reaches the owner's inbox subject and a client's name.
 *
 * This is a check of the field's SHAPE (is there a web address or markup in it), never of what the
 * words mean; meaning is read by a model (services/events/requestSpamCheck.ts). Links stay welcome
 * in the notes. Shared by the server (the rule) and the browser (so a person is told before the
 * form is sent and keeps what they typed).
 */
export type LinkFreeField = "name" | "company" | "eventType" | "title";

export const LINK_FREE_LINES: Record<LinkFreeField, string> = {
  name: "Please put your name here, without a link",
  company: "Please put your company here, without a link",
  eventType: "Please put the kind of event here, without a link",
  title: "Please put your job title here, without a link",
};

/** Endings a web address commonly has. A short list on purpose: "St.Louis" is not a link. */
const ENDINGS = "com|net|org|info|biz|ru|su|cn|io|co|me|ly|cc|xyz|top|online|site|shop|click|link|live|vip|pro|club|app|dev|ai|uk|de|fr|in|us|to|gl|tk|ga|cf|ml|gq|icu|buzz|sbs|cfd|lol|fun|store|space|website|world|today|life|ink|one|win|bid|gg|page";

const SCHEME = /\b(?:https?|ftp)\s*:\s*\/\//i;
const WWW = /\bwww\.[^\s.]+\.[^\s]/i;
const ADDRESS_WITH_PATH = new RegExp(`(?:^|[^a-z0-9@.-])(?:[a-z0-9-]+\\.)+(?:${ENDINGS})(?:/|\\?)\\S`, "i");
const BARE_ADDRESS = new RegExp(`(?:^|[^a-z0-9@.-])(?:[a-z0-9-]{2,}\\.)+(?:${ENDINGS})(?![a-z0-9-]|\\.[a-z0-9])`, "i");
/** An HTML tag or comment, a BBCode link, or a Markdown link. "<3" is none of them. */
const MARKUP = /<\s*[a-z!/]|\[\s*\/?\s*url\b|\]\s*\(/i;

export function holdsLinkOrMarkup(value: string, field: LinkFreeField): boolean {
  // Full-width letters and dots read as a link to a person, so they are read as one here.
  const text = value.normalize("NFKC").replace(/。/g, ".");
  if (SCHEME.test(text) || WWW.test(text) || ADDRESS_WITH_PATH.test(text) || MARKUP.test(text)) return true;
  // A company is often called by its address ("Booking.com"), so only there is a bare one allowed.
  return field !== "company" && BARE_ADDRESS.test(text);
}

/** The first of these fields that holds a link or markup, or nothing when they are all words. */
export function firstLinkField(values: Partial<Record<LinkFreeField, string>>): LinkFreeField | undefined {
  return (Object.keys(LINK_FREE_LINES) as LinkFreeField[]).find((field) => holdsLinkOrMarkup(values[field] || "", field));
}

export function isLinkFreeField(value: string | undefined): value is LinkFreeField {
  return Boolean(value) && Object.prototype.hasOwnProperty.call(LINK_FREE_LINES, value as string);
}
