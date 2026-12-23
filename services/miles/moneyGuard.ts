/**
 * The hard stop behind "Miles never says a price": a code check on the one kind of text he repeats
 * that a person typed (a signed package, a confirmed scope). It fails closed. A false alarm only
 * means a person answers instead.
 */
const MONEY = /[$€£¥]|\b(?:usd|eur|gbp|dollars?|euros?|bucks|discount(?:s|ed)?|refund(?:s|ed)?|invoices?|deposit)\b|\b\d+(?:[.,]\d+)?\s?k\b|\d\s?%\s?off/i;

export function saysMoney(text: string): boolean {
  return MONEY.test(text);
}
