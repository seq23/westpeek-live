"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { askMilesAction, pressMilesAction } from "@/lib/actions/milesActions";
import { MilesLabel } from "@/components/miles/MilesLabel";
import { MAX_NOTE_LENGTH, MAX_QUESTION_LENGTH, MILES_BUTTONS, MILES_FIRST_MESSAGE, MILES_STANDING_LINE, MILES_TOPICS, MILES_TYPED_FIRST_MESSAGE, milesTypedNotice } from "@/services/miles/voice";
import type { MilesAskTopic, MilesAskView, MilesButton, MilesSurface } from "@/types/miles";
import { pagePoll } from "@/lib/ui/pagePoll";

const POLL_MS = 10_000;

interface Props {
  eventId: string;
  surface: MilesSurface;
  initialAsks: MilesAskView[];
  /** In the chat rail it opens on a tap, so the room's own conversation stays first. */
  collapsed?: boolean;
  /** Typed questions are on for this event (decided on the server, and asked again there). */
  typed?: boolean;
  googleBackup?: boolean;
  /** Set when nobody on this page can ask: a preview, or staff looking at a guest's page. */
  readOnlyReason?: string;
  /** What this client asked for on an earlier event. */
  lastAsk?: { eventName: string; asked: string };
}

type Answer = { reply: string; link?: { label: string; href: string } };

/**
 * The concierge. The first screen says what Miles is, what he can't do, and keeps "Talk to a person"
 * in view; answers appear under it. Where typed questions are on, the notice sits above the box, so
 * it is read before anything is typed.
 */
export function MilesConcierge({ eventId, surface, initialAsks, collapsed = false, typed = false, googleBackup = false, readOnlyReason, lastAsk }: Props) {
  const [open, setOpen] = useState(!collapsed);
  const [asks, setAsks] = useState(initialAsks);
  const [answer, setAnswer] = useState<Answer>();
  const [error, setError] = useState("");
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const [question, setQuestion] = useState("");
  const questionKey = useRef("");
  const [topic, setTopic] = useState<MilesAskTopic>("question");
  const [pending, startTransition] = useTransition();
  // One key per ask, kept across a retry, so a dropped answer can never open the same ask twice.
  const askKey = useRef("");
  const waiting = asks.some((ask) => !ask.answered);

  const readReplies = useCallback(async (signal: AbortSignal) => {
    if (document.visibilityState !== "visible" || !navigator.onLine) return;
    try {
      const response = await fetch(`/api/miles/asks?eventId=${encodeURIComponent(eventId)}&surface=${surface}`, { cache: "no-store", signal });
      const body = (await response.json()) as { ok: boolean; asks?: MilesAskView[] };
      if (body.ok && body.asks) setAsks(body.asks);
    } catch {
      // Keep what is on screen; the next poll tries again.
    }
  }, [eventId, surface]);

  useEffect(() => {
    if (!waiting) return;
    const polling = pagePoll(readReplies);
    const timer = window.setInterval(polling.run, POLL_MS);
    document.addEventListener("visibilitychange", polling.run);
    return () => { polling.stop(); window.clearInterval(timer); document.removeEventListener("visibilitychange", polling.run); };
  }, [waiting, readReplies]);

  function press(button: MilesButton) {
    setError("");
    if (button === "person") { setAnswer(undefined); setWriting(true); return; }
    setWriting(false);
    startTransition(async () => {
      try {
        const result = await pressMilesAction({ eventId, surface, button, key: crypto.randomUUID() });
        if (result.ok) setAnswer({ reply: result.reply, link: result.link });
        else { setAnswer(undefined); setError(result.error); }
      } catch {
        setAnswer(undefined);
        setError("You look offline. Check your connection and tap again.");
      }
    });
  }

  function ask() {
    if (!question.trim()) return;
    setError("");
    setAnswer(undefined);
    setWriting(false);
    // The same key until an answer arrives, so a retry can never open a second ask.
    questionKey.current ||= crypto.randomUUID();
    startTransition(async () => {
      try {
        const result = await askMilesAction({ eventId, surface, question, key: questionKey.current });
        if (!result.ok) { setError(result.error); return; }
        questionKey.current = "";
        const sent = result.ask;
        if (sent) setAsks((before) => [sent, ...before.filter((item) => item.id !== sent.id)]);
        setAnswer({ reply: result.reply, link: result.link });
        setQuestion("");
      } catch {
        setError("I didn't get that. Check your connection and press Ask again, or tap Talk to a person.");
      }
    });
  }

  function send() {
    setError("");
    askKey.current ||= crypto.randomUUID();
    startTransition(async () => {
      try {
        const result = await pressMilesAction({ eventId, surface, button: "person", note, topic, key: askKey.current });
        if (!result.ok) { setError(result.error); return; }
        askKey.current = "";
        const sent = result.ask;
        if (sent) setAsks((before) => [sent, ...before.filter((ask) => ask.id !== sent.id)]);
        setAnswer({ reply: result.reply });
        setWriting(false);
        setNote("");
        setTopic("question");
      } catch {
        setError("That was not sent. Check your connection and press Send again.");
      }
    });
  }

  const disabled = pending || Boolean(readOnlyReason);
  // A speaker or a crew member has no package here, and their page is already how they join.
  const buttons = surface === "speaker" || surface === "crew" ? MILES_BUTTONS.filter((item) => item.button === "start_time" || item.button === "person") : MILES_BUTTONS;
  return (
    <section className="rounded-3xl border border-brand-line bg-white p-4 sm:p-5" aria-label="Miles, West Peek's AI producer" data-testid="miles-concierge" data-open={open}>
      {collapsed ? (
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-11 w-full items-center justify-between gap-3 text-left" data-testid="miles-toggle">
          <span className="min-w-0"><MilesLabel /><span className="mt-1 block text-sm text-slate-700">{typed ? "I\u2019m an AI assistant. Ask about the event, or reach a person." : "I\u2019m an AI assistant. Start times, joining, or a person."}</span></span>
          <span className="shrink-0 text-sm font-semibold text-slate-950">{open ? "Close" : "Open"}</span>
        </button>
      ) : <MilesLabel as="h2" />}

      {open ? (
        <div className="mt-3">
          <p className="text-sm leading-6 text-slate-700" data-testid="miles-first-message">{typed ? MILES_TYPED_FIRST_MESSAGE : MILES_FIRST_MESSAGE}</p>
          <div className="mt-3 grid grid-cols-2 gap-2" data-testid="miles-buttons">
            {buttons.map(({ button, label }) => (
              <button key={button} type="button" disabled={disabled} onClick={() => press(button)} data-testid={`miles-button-${button}`} className={`min-h-12 rounded-2xl px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${button === "person" ? "bg-slate-950 text-white" : "border border-slate-300 bg-white text-slate-950"}`}>{label}</button>
            ))}
          </div>
          <p className="mt-3 text-sm leading-6 text-slate-700" data-testid="miles-standing-line">{MILES_STANDING_LINE}</p>
          {typed ? (
            <form className="mt-4 grid gap-2 border-t border-brand-line pt-4" onSubmit={(event) => { event.preventDefault(); ask(); }} data-testid="miles-ask-form">
              <p id={`miles-notice-${surface}`} className="text-sm leading-6 text-slate-700" data-testid="miles-notice">{milesTypedNotice(googleBackup)} <a href="/privacy" className="font-semibold underline">Privacy</a></p>
              <label className="grid gap-1 text-sm font-semibold text-slate-800">Ask Miles about this event
                <textarea value={question} onChange={(event) => { setQuestion(event.target.value); questionKey.current = ""; }} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (!disabled) ask(); } }} enterKeyHint="send" aria-describedby={`miles-notice-${surface}`} required maxLength={MAX_QUESTION_LENGTH} rows={2} disabled={Boolean(readOnlyReason)} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-normal disabled:opacity-50" data-testid="miles-question" />
              </label>
              <button type="submit" disabled={disabled} className="min-h-12 rounded-2xl bg-slate-950 px-4 text-sm font-semibold text-white disabled:opacity-50" data-testid="miles-ask-send">{pending && !writing ? "Asking" : "Ask"}</button>
            </form>
          ) : null}
          {readOnlyReason ? <p className="mt-3 rounded-2xl bg-slate-100 p-3 text-sm text-slate-700" data-testid="miles-read-only">{readOnlyReason}</p> : null}

          {writing ? (
            <form className="mt-4 grid gap-3 border-t border-brand-line pt-4" onSubmit={(event) => { event.preventDefault(); send(); }} data-testid="miles-person-form">
              {lastAsk ? <p className="whitespace-pre-line break-words text-sm leading-6 text-slate-700" data-testid="miles-last-ask">Last time, for {lastAsk.eventName}, you asked: &ldquo;{lastAsk.asked}&rdquo;</p> : null}
              <label className="grid gap-1 text-sm font-semibold text-slate-800">What is it about?
                <select value={topic} onChange={(event) => setTopic(event.target.value as MilesAskTopic)} className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-normal" data-testid="miles-topic">
                  {MILES_TOPICS.map((item) => <option key={item.topic} value={item.topic}>{item.label}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm font-semibold text-slate-800">Your message to a person
                <textarea value={note} onChange={(event) => setNote(event.target.value)} required maxLength={MAX_NOTE_LENGTH} rows={3} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-normal" data-testid="miles-note" />
              </label>
              <button type="submit" disabled={disabled} className="min-h-12 rounded-2xl bg-slate-950 px-4 text-sm font-semibold text-white disabled:opacity-50" data-testid="miles-send">{pending ? "Sending" : "Send to a person"}</button>
            </form>
          ) : null}

          <div aria-live="polite">
            {pending && !writing ? <p className="mt-4 text-sm text-slate-600">Checking the event.</p> : null}
            {error ? <p className="mt-4 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900" data-testid="miles-error">{error}</p> : null}
            {answer && !pending ? (
              <div className="mt-4 rounded-2xl bg-slate-100 p-3 text-sm leading-6 text-slate-900" data-testid="miles-answer">
                <p className="whitespace-pre-line break-words">{answer.reply}</p>
                {answer.link ? <a href={answer.link.href} className="mt-2 inline-flex min-h-11 items-center font-semibold underline" data-testid="miles-answer-link">{answer.link.label}</a> : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {asks.length && (open || waiting || collapsed) ? (
        <ul className="mt-4 space-y-2 border-t border-brand-line pt-4" aria-label="Your asks" data-testid="miles-asks">
          {asks.map((ask) => (
            <li key={ask.id} className="text-sm leading-6 text-slate-700" data-testid="miles-ask" data-answered={ask.answered}>
              <p className="whitespace-pre-line break-words"><span className="font-semibold text-slate-950">You asked:</span> {ask.message}</p>
              {ask.answered
                ? <p className="mt-1 whitespace-pre-line break-words rounded-2xl bg-emerald-50 p-3 text-emerald-950" data-testid="miles-ask-reply"><span className="font-semibold">{ask.repliedBy || "The team"} replied:</span> {ask.reply}</p>
                : <p className="mt-1" data-testid="miles-ask-owner">{ask.replyByLabel ? `With ${ask.ownerName}. Reply by ${ask.replyByLabel}.` : `With ${ask.ownerName}.`}</p>}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
