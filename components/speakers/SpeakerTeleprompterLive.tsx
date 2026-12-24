"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CueDeckVersion, SpeakerLiveCueState, SpeakerStageState } from "@/types/specialGuest";
import { actionForKey, clampFontStep, clampSpeed, DEFAULT_PREFS, FONT_STEPS, parsePrefs, prefsStorageKey, resumeCardIndex, scrollStep, SPEED_STEP, type TeleprompterPrefs } from "@/lib/speakers/teleprompterPrefs";
import { pagePoll } from "@/lib/ui/pagePoll";

interface Snapshot {
  approved: CueDeckVersion | null;
  pendingVersionNumber: number | null;
  liveCue: SpeakerLiveCueState | null;
  stage: SpeakerStageState;
}

/**
 * The speaker's cue-card / teleprompter view: the APPROVED deck for THIS speaker, next / previous
 * card, large type, and — polled every ~5s — a "producer pushed a change" banner when the crew
 * updates the deck while they are live, plus the live cue banner ("wrap in 2 min").
 *
 * Reading aids (22 Dec 2026, a live-event producer's list): text size, auto-scroll at a chosen
 * speed that never starts by itself, mirror for a glass prompter, a narrow column that fits beside
 * the speaker's own camera, hotkeys, and the settings and card kept on this device between visits.
 */
/** `speakerId` is set only in view-as mode: the crew reader polls THAT speaker's deck (the route allows it for a crew cookie). */
export function SpeakerTeleprompterLive({ eventId, initial, fullScreenHref, speakerId }: { eventId: string; initial: Snapshot; fullScreenHref?: string; speakerId?: string }) {
  const [snapshot, setSnapshot] = useState<Snapshot>(initial);
  const [index, setIndex] = useState(0);
  const [changed, setChanged] = useState<string | null>(null);
  const [large, setLarge] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [prefs, setPrefs] = useState<TeleprompterPrefs>(DEFAULT_PREFS);
  const [scrolling, setScrolling] = useState(false);
  const [atEnd, setAtEnd] = useState(false);
  const viewport = useRef<HTMLDivElement | null>(null);
  const position = useRef(0);
  const storageKey = prefsStorageKey(eventId, speakerId);
  const initialDeckId = initial.approved?.id || "";
  const initialCardCount = initial.approved?.cards?.length || 0;
  // After the first render (the server and the browser must paint the same), bring back this device's settings and card.
  useEffect(() => {
    let saved = DEFAULT_PREFS;
    try { saved = parsePrefs(window.localStorage.getItem(storageKey)); } catch { /* storage blocked: defaults */ }
    setPrefs(saved);
    setIndex(resumeCardIndex(saved, initialDeckId, initialCardCount));
    setHydrated(true);
  }, [storageKey, initialDeckId, initialCardCount]);
  const seenVersion = useRef(initial.approved?.id || "");
  const seenCue = useRef(initial.liveCue?.pushedAt || "");

  const readDeck = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetch(`/api/speaker/cue-deck?eventId=${encodeURIComponent(eventId)}${speakerId ? `&speakerId=${encodeURIComponent(speakerId)}` : ""}`, { cache: "no-store", signal });
      const json = await response.json();
      if (!json.ok) return;
      const next: Snapshot = { approved: json.approved, pendingVersionNumber: json.pendingVersionNumber, liveCue: json.liveCue, stage: json.stage };
      setSnapshot(next);
      const versionId = next.approved?.id || "";
      if (versionId && versionId !== seenVersion.current) {
        if (seenVersion.current) setChanged(`Producer pushed a change: version ${next.approved?.versionNumber} is now live.`);
        seenVersion.current = versionId;
        setIndex(0);
      }
      if (next.liveCue?.pushedAt && next.liveCue.pushedAt !== seenCue.current) seenCue.current = next.liveCue.pushedAt;
    } catch {
      // keep the last good snapshot
    }
  }, [eventId, speakerId]);

  useEffect(() => {
    const polling = pagePoll(readDeck);
    const interval = window.setInterval(polling.run, 5_000);
    return () => { polling.stop(); window.clearInterval(interval); };
  }, [readDeck]);

  const deck = snapshot.approved;
  const cards = deck?.cards || [];
  const card = cards[Math.min(index, Math.max(0, cards.length - 1))];
  const deckId = deck?.id || "";
  const cardCount = cards.length;
  const scale = FONT_STEPS[clampFontStep(prefs.fontStep)];
  const titleRem = (large ? 3.75 : 2.25) * scale;
  const bodyRem = (large ? 2.25 : 1.5) * scale;

  // Keep the settings and the card on this device (never before they were read back, or the defaults would overwrite them).
  useEffect(() => {
    if (!hydrated) return;
    try { window.localStorage.setItem(storageKey, JSON.stringify({ ...prefs, deckId, cardIndex: index })); } catch { /* storage blocked: nothing kept, nothing broken */ }
  }, [hydrated, storageKey, prefs, deckId, index]);

  const goToCard = useCallback((next: number) => {
    setIndex(() => Math.max(0, Math.min(cardCount - 1, next)));
  }, [cardCount]);

  // A new card starts at its top and waits: scrolling only ever starts when the speaker asks.
  useEffect(() => {
    setScrolling(false);
    setAtEnd(false);
    position.current = 0;
    if (viewport.current) viewport.current.scrollTop = 0;
  }, [index, deckId]);

  useEffect(() => {
    if (!scrolling) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const el = viewport.current;
      if (!el) return;
      if (Math.abs(el.scrollTop - position.current) > 1.5) position.current = el.scrollTop; // the speaker moved it by hand
      const step = scrollStep(position.current, now - last, prefs.speed, Math.max(0, el.scrollHeight - el.clientHeight));
      last = now;
      position.current = step.next;
      el.scrollTop = step.next;
      if (step.atEnd) { setScrolling(false); setAtEnd(true); return; }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [scrolling, prefs.speed]);

  const change = (patch: Partial<TeleprompterPrefs>) => setPrefs((current) => ({ ...current, ...patch }));
  const toggleScroll = useCallback(() => {
    if (!cardCount) return;
    setAtEnd(false);
    if (atEnd) { position.current = 0; if (viewport.current) viewport.current.scrollTop = 0; }
    setScrolling((value) => !value);
  }, [cardCount, atEnd]);

  // Hotkeys own the keyboard only on the teleprompter page itself or in full screen. Embedded in the green room
  // (which has the "Open teleprompter" link) the page still scrolls and the paste box still types.
  const hotkeysOn = !fullScreenHref || large;
  useEffect(() => {
    if (!hotkeysOn) return;
    const onKey = (event: KeyboardEvent) => {
      const action = actionForKey({ key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, target: event.target as HTMLElement | null });
      if (!action) return;
      if (action === "exit-full-screen" && !large) return;
      event.preventDefault();
      if (action === "toggle-scroll") toggleScroll();
      else if (action === "faster") setPrefs((c) => ({ ...c, speed: clampSpeed(c.speed + SPEED_STEP) }));
      else if (action === "slower") setPrefs((c) => ({ ...c, speed: clampSpeed(c.speed - SPEED_STEP) }));
      else if (action === "bigger") setPrefs((c) => ({ ...c, fontStep: clampFontStep(c.fontStep + 1) }));
      else if (action === "smaller") setPrefs((c) => ({ ...c, fontStep: clampFontStep(c.fontStep - 1) }));
      else if (action === "mirror") setPrefs((c) => ({ ...c, mirror: !c.mirror }));
      else if (action === "narrow") setPrefs((c) => ({ ...c, narrow: !c.narrow }));
      else if (action === "next") setIndex((value) => Math.max(0, Math.min(cardCount - 1, value + 1)));
      else if (action === "prev") setIndex((value) => Math.max(0, Math.min(cardCount - 1, value - 1)));
      else if (action === "full-screen") setLarge((value) => !value);
      else if (action === "exit-full-screen") setLarge(false);
      else if (action === "to-top") { position.current = 0; setAtEnd(false); if (viewport.current) viewport.current.scrollTop = 0; }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hotkeysOn, large, toggleScroll, cardCount]);
  return (
    <div className={`space-y-4 ${large ? "wpl-as-authored fixed inset-0 z-50 overflow-y-auto bg-black p-6" : ""}`} data-testid="speaker-teleprompter" data-version={deck?.versionNumber ?? 0} data-card-index={index} data-hydrated={hydrated ? "true" : "false"} data-font-step={prefs.fontStep} data-speed={prefs.speed} data-mirror={prefs.mirror ? "true" : "false"} data-narrow={prefs.narrow ? "true" : "false"} data-scrolling={scrolling ? "true" : "false"}>
      {snapshot.liveCue?.text ? <div className="rounded-3xl bg-brand-orange p-5 text-2xl font-black text-white shadow-lg" role="status" data-testid="live-cue-banner">{snapshot.liveCue.text} <span className="ml-2 text-sm font-bold opacity-80">· from {snapshot.liveCue.pushedBy}</span></div> : null}
      {changed ? <div className="flex items-center justify-between gap-3 rounded-3xl border border-amber-300 bg-amber-50 p-4 text-sm font-bold text-amber-900" role="status" data-testid="deck-changed-banner"><span>{changed}</span><button type="button" onClick={() => setChanged(null)} className="rounded-full border border-amber-400 px-3 py-1 text-xs">Got it</button></div> : null}
      <div className={`wpl-as-authored mx-auto rounded-3xl p-6 text-white ${prefs.narrow ? "max-w-sm" : ""} ${large ? "bg-black" : "bg-slate-950"}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-black uppercase tracking-[0.25em] text-brand-orange">{deck ? `Approved cue cards · v${deck.versionNumber} · ${deck.author === "producer" ? "producer" : "you"}${deck.approvedBy ? ` · approved by ${deck.approvedBy}` : ""}` : "Cue cards"}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setLarge((value) => !value)} className="rounded-full border border-white/30 px-3 py-1 text-xs font-bold" data-testid="teleprompter-large-toggle">{large ? "Exit full screen" : "Full screen"}</button>
            {fullScreenHref && !large ? <a href={fullScreenHref} className="rounded-full border border-white/30 px-3 py-1 text-xs font-bold">Open teleprompter</a> : null}
          </div>
        </div>
        {cards.length ? (
          <div className="mt-6">
            <p className="text-sm text-slate-400" data-testid="teleprompter-card-position">Card {Math.min(index, cards.length - 1) + 1} of {cards.length}</p>
            <div ref={viewport} className={`mt-2 overflow-y-auto pr-1 ${large ? "max-h-[62vh]" : "max-h-[55vh]"}`} style={prefs.mirror ? { transform: "scaleX(-1)" } : undefined} data-testid="teleprompter-viewport" tabIndex={0} aria-label="Cue card text">
              <h2 className="break-words font-black leading-tight" style={{ fontSize: `${titleRem}rem` }} data-testid="teleprompter-card-title">{card?.title}</h2>
              {card?.body ? <p className="mt-4 whitespace-pre-wrap break-words leading-relaxed" style={{ fontSize: `${bodyRem}rem` }} data-testid="teleprompter-card-body">{card.body}</p> : null}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Reading controls" data-testid="teleprompter-controls">
              <button type="button" onClick={toggleScroll} aria-pressed={scrolling} className="min-h-[44px] rounded-full bg-brand-orange px-5 text-sm font-black text-white" data-testid="teleprompter-scroll-toggle">{scrolling ? "Pause scroll" : atEnd ? "Scroll again" : "Start scroll"}</button>
              <button type="button" onClick={() => change({ speed: clampSpeed(prefs.speed - SPEED_STEP) })} className="min-h-[44px] min-w-[44px] rounded-full border border-white/30 px-3 text-sm font-bold" aria-label="Scroll slower" data-testid="teleprompter-slower">Slower</button>
              <span className="text-xs font-bold text-slate-300" data-testid="teleprompter-speed-label">Speed {prefs.speed / SPEED_STEP}</span>
              <button type="button" onClick={() => change({ speed: clampSpeed(prefs.speed + SPEED_STEP) })} className="min-h-[44px] min-w-[44px] rounded-full border border-white/30 px-3 text-sm font-bold" aria-label="Scroll faster" data-testid="teleprompter-faster">Faster</button>
              <button type="button" onClick={() => change({ fontStep: clampFontStep(prefs.fontStep - 1) })} disabled={prefs.fontStep <= 0} className="min-h-[44px] min-w-[44px] rounded-full border border-white/30 px-3 text-sm font-bold disabled:opacity-40" aria-label="Smaller text" data-testid="teleprompter-smaller">A&minus;</button>
              <button type="button" onClick={() => change({ fontStep: clampFontStep(prefs.fontStep + 1) })} disabled={prefs.fontStep >= FONT_STEPS.length - 1} className="min-h-[44px] min-w-[44px] rounded-full border border-white/30 px-3 text-sm font-bold disabled:opacity-40" aria-label="Bigger text" data-testid="teleprompter-bigger">A+</button>
              <button type="button" onClick={() => change({ mirror: !prefs.mirror })} aria-pressed={prefs.mirror} className="min-h-[44px] rounded-full border border-white/30 px-3 text-sm font-bold aria-pressed:bg-white aria-pressed:text-slate-950" data-testid="teleprompter-mirror">Mirror</button>
              <button type="button" onClick={() => change({ narrow: !prefs.narrow })} aria-pressed={prefs.narrow} className="min-h-[44px] rounded-full border border-white/30 px-3 text-sm font-bold aria-pressed:bg-white aria-pressed:text-slate-950" data-testid="teleprompter-narrow">Beside my camera</button>
            </div>
            <p className="mt-2 text-xs text-slate-300" role="status" data-testid="teleprompter-scroll-status">{scrolling ? "Scrolling. Space pauses." : atEnd ? "End of this card." : "Paused. Press Space or Start scroll when you are ready."}</p>
            <div className="mt-4 flex gap-3">
              <button type="button" onClick={() => goToCard(index - 1)} disabled={index <= 0} className="min-h-[44px] rounded-full border border-white/30 px-5 py-3 text-sm font-black disabled:opacity-40" data-testid="teleprompter-prev">Previous</button>
              <button type="button" onClick={() => goToCard(index + 1)} disabled={index >= cards.length - 1} className="min-h-[44px] rounded-full bg-white px-5 py-3 text-sm font-black text-slate-950 disabled:opacity-40" data-testid="teleprompter-next">Next card</button>
            </div>
            <details className="mt-4 text-xs text-slate-300"><summary className="cursor-pointer font-bold">Keyboard shortcuts</summary><p className="mt-2 leading-relaxed" data-testid="teleprompter-shortcuts">Space start or pause scroll. Up and Down change the speed. + and &minus; change the text size. Left and Right change card. M mirror. N narrow column beside your camera. F full screen, Esc leaves it. Home back to the top of the card. Shortcuts work on the teleprompter page and in full screen. Your settings and place are kept on this device.</p></details>
          </div>
        ) : (
          <p className="mt-6 rounded-2xl bg-white/10 p-6 text-lg text-slate-200" data-testid="teleprompter-empty">No approved cue cards yet for you. The producer writes them from the command page; anything you paste below waits for their approval.</p>
        )}
        {deck?.talkingPoints?.length ? <div className="mt-6 rounded-2xl bg-white/10 p-4"><p className="text-xs font-black uppercase tracking-wide text-slate-300">Talking points</p><ul className={`mt-2 list-disc space-y-1 pl-5 ${large ? "text-2xl" : "text-base"}`} data-testid="teleprompter-talking-points">{deck.talkingPoints.map((point, position) => <li key={`${position}-${point}`}>{point}</li>)}</ul></div> : null}
        {deck?.script ? <details className="mt-4 rounded-2xl bg-white/10 p-4"><summary className="cursor-pointer text-xs font-black uppercase tracking-wide text-slate-300">Script</summary><p className={`mt-2 whitespace-pre-wrap leading-relaxed ${large ? "text-3xl" : "text-lg"}`} data-testid="teleprompter-script">{deck.script}</p></details> : null}
        {snapshot.pendingVersionNumber ? <p className="mt-4 text-xs font-bold text-amber-300" data-testid="teleprompter-pending-note">Version {snapshot.pendingVersionNumber} is waiting for producer approval.</p> : null}
      </div>
    </div>
  );
}
