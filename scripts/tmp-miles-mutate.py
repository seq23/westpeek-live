"""Undo each fix in turn, run its test, expect red, restore. Run from the worktree root."""
import pathlib
import re
import subprocess
import sys

CHAT = "services/miles/chat.ts"
MODELS = "services/miles/chatModels.ts"
DOOR = "services/miles/aiDoor.ts"
FILE_STORE = "services/runtime/fileRuntimeStore.ts"
T = "tests/unit/milesTypedChat.test.ts"
D1T = "tests/unit/d1RuntimeStore.test.ts"

STOP_AFTER = """    // Stop was pressed while the model was thinking: what it said is not used.
    if ((await store.getMilesAiSettings())?.stopped !== false) return { ok: false, reason: "stopped" };
"""

CASES = [
    ("checker reads the draft in the facts' language", "services/miles/chat.ts", "compose(rows, false);", "compose(rows, spanish);", "tests/unit/milesTypedChat.test.ts", "comes in Spanish"),
    ("a title is not a second fact", "services/miles/chatFacts.ts", "text && text !== title", "text", "tests/unit/milesTypedChat.test.ts", "own session"),
    ("the event description is quoted as written", "services/miles/chatFacts.ts", "en: sentence, es: sentence, asWritten: true });", "en: `About ${name}: ${sentence}`, es: sentence, asWritten: true });", "tests/unit/milesTypedChat.test.ts", "own session"),
    ("typed chat on TEST events only", CHAT, 'return event.source !== "seed" && isTestEvent(event);', "return true;", T, "is off for a real event"),
    ("per-person limit", FILE_STORE, ">= limits.perMinute ||", ">= 1e9 ||", T, "stops one person"),
    ("per-address limit", FILE_STORE, ">= limits.addressPerDay", ">= 1e9", T, "stops one address"),
    ("daily model-call cap", FILE_STORE, "today.length >= limits.dayCalls", "today.length >= 1e9", T, "stops calling the model"),
    ("stop pressed while the model thinks", DOOR, STOP_AFTER, "", T, "pressed while the model is thinking"),
    ("second meaning check", CHAT, 'if (!checked.value) return { kind: "handoff", spanish };', "", T, "when the check"),
    ("country gate on the free Gemini lane", MODELS, '!NO_FREE_GEMINI.has(country || "")', "true", T, "never reaches Google"),
    ("masking refuses what it cannot be sure of", MODELS, "return sure ? text : undefined;", "return text;", T, "masks known names|reaches Google only"),
    ("Gemini gets labels, not names", CHAT, 'const rowText = (row: Fact) => (lane === "gm" ? row.masked! : row.en);', "const rowText = (row: Fact) => row.en;", T, "reaches Google only"),
    ("sign-in needed on speaker and crew pages", "lib/actions/milesActions.ts", 'if (!asker && surface !== "venue") return { ok: false, error: SIGN_IN_FIRST };\n    const requestHeaders', "const requestHeaders", T, "a speaker is who|a crew page asks"),
    ("huge paste refused", CHAT, "if (question.length > MAX_QUESTION_LENGTH) return", "if (question.length > 1e9) return", T, "refuses a huge paste"),
    ("no model call when the ledger cannot be written", DOOR, 'console.error(`[miles] ledger unreadable, no model call: ${error instanceof Error ? error.message : String(error)}`);\n    return { ok: false, reason: "failed" };', "", T, "when the ledger cannot be written"),
    ("reply check on the words shown", DOOR, 'if (!verdict.ok) return { ok: false, reason: "blocked", why: verdict.why };', "", T, ""),
    ("no model means the event's details", CHAT, 'outcome.kind === "down" && facts ? fixedDetails(facts) : undefined', "undefined", T, "gives the event's details"),
    ("a slow model is cut off", MODELS, "const TIMEOUT_MS = 6_000;", "const TIMEOUT_MS = 12_000;", T, "too slow"),
    ("no key means no Gemini lane", MODELS, "return geminiKeySet() &&", "return", T, "gives the event's details"),
    ("a speaker's own session comes first", "services/miles/chatFacts.ts", "mine ? 1 :", "mine ? 4 :", T, "own session first"),
    ("a venue address fits a busy event", CHAT, "CHAT_PER_ADDRESS_DAY = 200;", "CHAT_PER_ADDRESS_DAY = 60;", T, "busy venue"),
    ("the day's call ceiling fits a busy event", CHAT, "FREE_CALLS_PER_DAY = 400;", "FREE_CALLS_PER_DAY = 200;", T, "busy venue"),
    ("the notice names Google only with a key", "services/miles/voice.ts", "const google = googleBackup ?", "const google = true ?", T, "names Google in the notice"),
    ("an off-topic message asks nobody", CHAT, 'picked.value.offTopic ? "offtopic" : "handoff"', '"handoff"', T, "off-topic message once"),
    ("a named row beats the off-topic flag", CHAT, "said.offTopic === true && !ids.length", "said.offTopic === true", T, "does not brush off"),
    ("the hand-off sentence", CHAT, '"Good question. "', '""', T, "says who was asked"),
    ("Spanish hand-off has no English", CHAT, "const sent = spanish ? await", "const sent = spanish && !spanish ? await", T, "no English"),
    ("the model is told the asker's own session", CHAT, "own.length ?", "own.length > 99 ?", T, "asker's own"),
    ("per-person limit on D1", "services/runtime/d1RuntimeStore.ts", "limits.minuteSince, limits.perMinute,", "limits.minuteSince, 1000000,", D1T, "counts typed questions"),
    ("the organizer's words are marked as a quote in Spanish", CHAT, '${row.asWritten ? "Del organizador: " : ""}', "", T, "quote inside a Spanish answer"),
    ("the quote mark is one of the words the reply check allows", CHAT, "[row.en, spanishText(row)]", "[row.en, row.es]", T, "quote inside a Spanish answer"),
    ("each room has a row of its own", "services/miles/chatFacts.ts", "of Array.from(rooms)) {", "of Array.from(new Map<string, string[]>())) {", T, "row of its own"),
    ("a room a session already names is not repeated", CHAT, "const usable = readable.filter((row) => !row.roomRow ||", "const usable = readable.filter((row) => true ||", T, "does not repeat a room"),
]

weak = []
for label, path, old, new, test, pattern in CASES:
    file = pathlib.Path(path)
    original = file.read_text()
    at = original.rfind(old)
    if at < 0:
        print(f"NOAPPLY  {label}", flush=True)
        weak.append(label)
        continue
    try:
        file.write_text(original[:at] + new + original[at + len(old):])
        command = ["npx", "vitest", "run", test, "--reporter=dot", "--testTimeout=60000"] + (["-t", pattern] if pattern else [])
        done = subprocess.run(command, capture_output=True, text=True, timeout=600)
    finally:
        file.write_text(original)
    out = re.sub(r"\x1b\[[0-9;]*m", "", done.stdout + done.stderr)
    summary = next((line.strip() for line in out.splitlines() if re.match(r"\s*Tests\s", line)), "no test summary")
    red = done.returncode != 0 and "failed" in summary
    if not red:
        weak.append(label)
    print(f"{'RED  ' if red else 'GREEN'}  {label}  [{pattern or 'whole file'}]  {summary}", flush=True)

print(f"{len(CASES)} mutations, {len(weak)} not red", flush=True)
sys.exit(1 if weak else 0)
