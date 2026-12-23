import { describe, expect, it } from "vitest";
import { actionForKey, clampSpeed, DEFAULT_PREFS, FONT_STEPS, MAX_SPEED, MIN_SPEED, parsePrefs, prefsStorageKey, resumeCardIndex, scrollStep } from "@/lib/speakers/teleprompterPrefs";

describe("teleprompter saved settings", () => {
  it("falls back to defaults on nothing, junk or the wrong shape, and never throws", () => {
    for (const raw of [null, undefined, "", "{not json", "null", "42", '"x"', "[]"]) expect(parsePrefs(raw)).toEqual(DEFAULT_PREFS);
  });
  it("keeps good fields and fixes bad ones one by one", () => {
    const prefs = parsePrefs(JSON.stringify({ fontStep: 99, speed: 5000, mirror: "yes", narrow: true, deckId: "d1", cardIndex: -4 }));
    expect(prefs).toEqual({ fontStep: FONT_STEPS.length - 1, speed: MAX_SPEED, mirror: false, narrow: true, deckId: "d1", cardIndex: 0 });
  });
  it("speed snaps to steps of 10 inside the limits", () => {
    expect(clampSpeed(3)).toBe(MIN_SPEED);
    expect(clampSpeed(44)).toBe(40);
    expect(clampSpeed(46)).toBe(50);
    expect(clampSpeed(Number.NaN)).toBe(40);
  });
  it("is saved per event and per speaker, so a crew view-as never overwrites the speaker's own", () => {
    expect(prefsStorageKey("e1")).not.toBe(prefsStorageKey("e1", "s1"));
    expect(prefsStorageKey("e1", "s1")).not.toBe(prefsStorageKey("e2", "s1"));
  });
});

describe("position kept", () => {
  it("resumes only on the same approved deck version", () => {
    expect(resumeCardIndex({ deckId: "v1", cardIndex: 2 }, "v1", 5)).toBe(2);
    expect(resumeCardIndex({ deckId: "v1", cardIndex: 2 }, "v2", 5)).toBe(0); // producer pushed a change: start from the top
    expect(resumeCardIndex({ deckId: "v1", cardIndex: 2 }, "", 5)).toBe(0);
  });
  it("never lands past the last card or on an empty deck", () => {
    expect(resumeCardIndex({ deckId: "v1", cardIndex: 9 }, "v1", 3)).toBe(2);
    expect(resumeCardIndex({ deckId: "v1", cardIndex: 1 }, "v1", 0)).toBe(0);
    expect(resumeCardIndex({ deckId: "v1", cardIndex: 0 }, "v1", 1)).toBe(0);
  });
});

describe("hotkeys", () => {
  const body = { tagName: "BODY" };
  it("maps the keys a speaker uses", () => {
    expect(actionForKey({ key: " ", target: body })).toBe("toggle-scroll");
    expect(actionForKey({ key: "ArrowUp", target: body })).toBe("faster");
    expect(actionForKey({ key: "ArrowDown", target: body })).toBe("slower");
    expect(actionForKey({ key: "+", target: body })).toBe("bigger");
    expect(actionForKey({ key: "-", target: body })).toBe("smaller");
    expect(actionForKey({ key: "m", target: body })).toBe("mirror");
    expect(actionForKey({ key: "ArrowRight", target: body })).toBe("next");
    expect(actionForKey({ key: "ArrowLeft", target: body })).toBe("prev");
    expect(actionForKey({ key: "f", target: body })).toBe("full-screen");
    expect(actionForKey({ key: "Escape", target: body })).toBe("exit-full-screen");
    expect(actionForKey({ key: "x", target: body })).toBeNull();
  });
  it("stays quiet while the speaker types in the paste box or any field", () => {
    for (const tagName of ["TEXTAREA", "INPUT", "SELECT"]) expect(actionForKey({ key: " ", target: { tagName } })).toBeNull();
    expect(actionForKey({ key: "m", target: { tagName: "DIV", isContentEditable: true } })).toBeNull();
  });
  it("leaves browser shortcuts alone", () => {
    expect(actionForKey({ key: "f", metaKey: true, target: body })).toBeNull();
    expect(actionForKey({ key: "-", ctrlKey: true, target: body })).toBeNull();
    expect(actionForKey({ key: "ArrowLeft", altKey: true, target: body })).toBeNull();
  });
  it("Space on a focused button presses that button instead of starting the scroll", () => {
    expect(actionForKey({ key: " ", target: { tagName: "BUTTON" } })).toBeNull();
    expect(actionForKey({ key: "Enter", target: { tagName: "A" } })).toBeNull();
    expect(actionForKey({ key: "m", target: { tagName: "BUTTON" } })).toBe("mirror");
  });
});

describe("auto-scroll", () => {
  it("moves speed x time and stops at the end", () => {
    expect(scrollStep(0, 100, 40, 500)).toEqual({ next: 4, atEnd: false });
    expect(scrollStep(499, 250, 160, 500)).toEqual({ next: 500, atEnd: true });
  });
  it("a card that does not scroll is at its end at once", () => {
    expect(scrollStep(0, 16, 40, 0).atEnd).toBe(true);
  });
  it("a stalled tab or a bad clock never jumps a screen", () => {
    expect(scrollStep(0, 60_000, 160, 10_000).next).toBe(40);
    expect(scrollStep(10, -5, 40, 100).next).toBe(10);
    expect(scrollStep(10, Number.NaN, 40, 100).next).toBe(10);
  });
});
