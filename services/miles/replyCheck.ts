import { saysMoney } from "@/services/miles/moneyGuard";

/**
 * The check between a model's words and a person (panel decision 4). It fails closed: it lists what
 * Miles MAY say, not what he may not, because a list of bad phrases only stops the ones somebody
 * thought of. A false alarm costs nothing: a person answers instead.
 *
 * A reply goes out only when
 *   1. every word is one of the event's own words or one of the few plain words below, and
 *   2. everything a sentence says about the event stands together in ONE row of the event, so a true
 *      time cannot be put on the wrong session.
 *
 * It does not read meaning: "the panel is not at 6:30 PM" is made of true words and gets out. Phase 6
 * puts a model's reading in front of this, on the same capped lane; this floor stays behind it.
 */
export type ReplyVerdict = { ok: true } | { ok: false; why: string };

export const MAX_MODEL_REPLY = 600;

// Built from strings: the compile target has no literal for the "u" flag.
const INVISIBLE = new RegExp("\\p{Cf}", "gu");
const WORD = new RegExp("[\\p{L}\\p{N}']+(?:[:.,]\\d+)*", "gu");
const LINK = /(?:https?:\/\/|www\.|\/[a-z])\S+|\S+@\S+/gi;

/** Words Miles may use whatever the event says. None of them grants, promises, prices or changes anything. */
const PLAIN = new Set("a ai am an and answer any are assistant at be browser can't details don't event event's here how i i'm if in is it it's miles next no not of on only open opens or peek peek's person plays pm read run show start starts talk tap that the then there they this to up want west what when where who will with you your".split(" "));
/** Words he may use only to say he can't. */
const REFUSING_ONLY = new Set("agree change have hear prices terms".split(" "));
const REFUSING = /\b(?:can't|don't)\b/;
/** Plain words that still make a claim when they stand together. */
const CLAIMS: Array<[RegExp, string]> = [
  [/\bi'm (?!miles\b|an ai\b|not a person\b)/, "blurs that he is an AI"],
  [/\b(?:is|it's|this is) (?:a |the )?person\b/, "blurs that he is an AI"],
  [/(?<!\bthey )\bwill\b/, "commits to something"],
];

/** One plain form: no look-alike characters, invisible letters or curly quotes to hide behind. */
export function plain(text: string): string {
  return text.normalize("NFKC").replace(INVISIBLE, "").replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
}

const wordsOf = (text: string): string[] => text.match(WORD) || [];
const linksOf = (text: string): string[] => (text.match(LINK) || []).map((link) => link.replace(/[.,;:!?]+$/, ""));

/** `facts`: the event's rows as text, one row to a sentence. */
export function checkReply(reply: string, facts: string): ReplyVerdict {
  const no = (why: string): ReplyVerdict => ({ ok: false, why });
  const text = plain(reply);
  if (!wordsOf(text).length) return no("empty");
  if (text.length > MAX_MODEL_REPLY) return no("too long");
  if (saysMoney(text)) return no("talks about money");
  for (const [pattern, why] of CLAIMS) if (pattern.test(text)) return no(why);

  const rows = plain(facts).split(/[.;] |[.;]$/).filter(Boolean).map((row) => ({ words: new Set<string>(wordsOf(row)), links: linksOf(row) }));
  for (const link of linksOf(text)) if (!rows.some((row) => row.links.includes(link))) return no("a link or address that is not in the event");

  for (const sentence of text.split(/[.!?] |[.!?]$/)) {
    const about: string[] = [];
    for (const clause of sentence.split(/,| and | but /)) {
      const refusing = REFUSING.test(clause);
      for (const word of wordsOf(clause)) {
        if (PLAIN.has(word)) continue;
        if (REFUSING_ONLY.has(word)) {
          if (!refusing) return no(`"${word}" without a no`);
          continue;
        }
        if (!rows.some((row) => row.words.has(word))) return no(`a word that is not the event's: ${word}`);
        if (!refusing) about.push(word);
      }
    }
    if (about.length && !rows.some((row) => about.every((word) => row.words.has(word)))) return no("joins details from different parts of the event");
  }
  return { ok: true };
}
