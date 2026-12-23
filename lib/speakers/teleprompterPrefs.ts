/**
 * Pure rules for the speaker teleprompter: saved settings, hotkeys, auto-scroll maths.
 * Kept free of React and the DOM so they are unit-tested on their own.
 */

/** Font size steps as a multiple of the base type. 1 is today's size. */
export const FONT_STEPS = [0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2] as const;
export const DEFAULT_FONT_STEP = 2;
/** Auto-scroll speed in pixels per second, in steps of 10. A calm read is about 40. */
export const MIN_SPEED = 10;
export const MAX_SPEED = 160;
export const SPEED_STEP = 10;
export const DEFAULT_SPEED = 40;

export interface TeleprompterPrefs {
  fontStep: number;
  speed: number;
  mirror: boolean;
  /** A narrow column, so the window can sit beside the speaker's own camera. */
  narrow: boolean;
  /** Where the speaker was: only trusted for the same approved deck version. */
  deckId: string;
  cardIndex: number;
}

export const DEFAULT_PREFS: TeleprompterPrefs = { fontStep: DEFAULT_FONT_STEP, speed: DEFAULT_SPEED, mirror: false, narrow: false, deckId: "", cardIndex: 0 };

export function prefsStorageKey(eventId: string, speakerId?: string) {
  return `wpl:teleprompter:${eventId}:${speakerId || "me"}`;
}

function clampInt(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

export function clampSpeed(value: number) {
  return clampInt(Math.round(value / SPEED_STEP) * SPEED_STEP, MIN_SPEED, MAX_SPEED, DEFAULT_SPEED);
}

export function clampFontStep(value: number) {
  return clampInt(value, 0, FONT_STEPS.length - 1, DEFAULT_FONT_STEP);
}

/** Reads saved settings. Anything missing, wrong or corrupt falls back to the default for that field; never throws. */
export function parsePrefs(raw: string | null | undefined): TeleprompterPrefs {
  if (!raw) return { ...DEFAULT_PREFS };
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return { ...DEFAULT_PREFS }; }
  if (!value || typeof value !== "object") return { ...DEFAULT_PREFS };
  const record = value as Record<string, unknown>;
  return {
    fontStep: clampFontStep(typeof record.fontStep === "number" ? record.fontStep : DEFAULT_FONT_STEP),
    speed: clampSpeed(typeof record.speed === "number" ? record.speed : DEFAULT_SPEED),
    mirror: record.mirror === true,
    narrow: record.narrow === true,
    deckId: typeof record.deckId === "string" ? record.deckId.slice(0, 120) : "",
    cardIndex: clampInt(record.cardIndex, 0, 10_000, 0),
  };
}

/** The card to open on: the saved one only when the approved deck is the same version, and never past the last card. */
export function resumeCardIndex(prefs: Pick<TeleprompterPrefs, "deckId" | "cardIndex">, deckId: string, cardCount: number) {
  if (!deckId || prefs.deckId !== deckId || cardCount <= 0) return 0;
  return Math.min(prefs.cardIndex, cardCount - 1);
}

export type TeleprompterAction = "toggle-scroll" | "faster" | "slower" | "bigger" | "smaller" | "mirror" | "narrow" | "next" | "prev" | "full-screen" | "exit-full-screen" | "to-top";

interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  /** The element that has focus. */
  target?: { tagName?: string; isContentEditable?: boolean } | null;
}

/**
 * Hotkeys. Never while the speaker is typing (the paste box on the same page), never with a
 * browser shortcut (Ctrl/Cmd/Alt), and Space or Enter on a focused button or link still presses it.
 */
export function actionForKey(event: KeyLike): TeleprompterAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const tag = (event.target?.tagName || "").toUpperCase();
  if (event.target?.isContentEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return null;
  const key = event.key;
  if ((key === " " || key === "Spacebar" || key === "Enter") && (tag === "BUTTON" || tag === "A" || tag === "SUMMARY")) return null;
  switch (key) {
    case " ": case "Spacebar": return "toggle-scroll";
    case "ArrowUp": return "faster";
    case "ArrowDown": return "slower";
    case "+": case "=": return "bigger";
    case "-": case "_": return "smaller";
    case "m": case "M": return "mirror";
    case "n": case "N": return "narrow";
    case "ArrowRight": return "next";
    case "ArrowLeft": return "prev";
    case "f": case "F": return "full-screen";
    case "Escape": return "exit-full-screen";
    case "Home": return "to-top";
    default: return null;
  }
}

/** One animation frame of auto-scroll: where to be, and whether the end of the card is reached. */
export function scrollStep(current: number, elapsedMs: number, speed: number, maxScroll: number) {
  const safeElapsed = Number.isFinite(elapsedMs) ? Math.min(Math.max(elapsedMs, 0), 250) : 0; // a stalled tab must not jump a screen
  const next = Math.min(maxScroll, current + (clampSpeed(speed) * safeElapsed) / 1000);
  return { next, atEnd: next >= maxScroll - 0.5 };
}
