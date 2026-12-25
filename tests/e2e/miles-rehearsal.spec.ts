import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "./fixtures";
import { gotoAndAssert } from "./helpers/assertNoAppError";
import { requiredDay1Default } from "./helpers/day1AccessDefaults";
import { producerPhone } from "./helpers/producerPhone";
import { grantCrewAccess, grantSpecialGuestAccess, isDeployedBrowserRun, loginAsOperator, openStageChat } from "./helpers/roleJourney";
import { ensureRuntimeEvent } from "../../services/events/runtimeEventOverlay";
import { morningFacts } from "../../services/miles/morningReport";
import { fillTemplate, templateFor } from "../../services/miles/templates";
import { MILES_STANDING_LINE } from "../../services/miles/voice";

/**
 * The whole show with Miles on it, rehearsed: one TEST event, and a window each for the operator, the
 * producer's phone, the crew, a speaker, the client and an attendee. Clock, cues, buttons, typed
 * questions, a hand-off to a person, the stop switch pressed mid-show, the end of the show and the
 * morning report written out but not sent. It saves a log and a picture of every screen under
 * artifacts/miles-rehearsal/, so a partner can read what each person saw.
 *
 * Local data only. This server has no model and no mail key: typed questions go to a person, and no
 * email can leave. Phone alerts go to a stand-in push service on this machine.
 */
test.skip(isDeployedBrowserRun(), "a rehearsal presses the stop switch and writes events; it never runs on a deployed site");
test.use({ actionTimeout: 15_000 });

// The morning report is rendered in this process, from the same file store the server writes.
process.env.AGENCY_EVENT_OS_RUNTIME_STORE ||= "file";
process.env.AGENCY_EVENT_OS_RUNTIME_STORE_PATH ||= ".runtime-data/local-playwright-runtime.json";

const OUT = "artifacts/miles-rehearsal";

test("a TEST show from the first cue to the morning report, everyone in their own window", async ({ page, browser }) => {
  test.setTimeout(420_000);
  mkdirSync(OUT, { recursive: true });
  const started = Date.now();
  const log: string[] = [];
  const say = (who: string, did: string, saw = "") => {
    const at = Math.round((Date.now() - started) / 1000);
    const line = `| ${Math.floor(at / 60)}:${String(at % 60).padStart(2, "0")} | ${who} | ${did} | ${saw.replace(/\s+/g, " ").replace(/\|/g, "/").trim().slice(0, 400)} |`;
    log.push(line);
    console.log(line);
  };
  const errors: string[] = [];
  const watch = (who: string, target: Page) => {
    target.on("pageerror", (error) => errors.push(`${who}: ${error.message.slice(0, 200)}`));
    target.on("console", (message) => {
      if (message.type() !== "error") return;
      const url = message.location().url;
      // A local run has no video service, so the token route refuses with a 503 on purpose. Only that one is excused.
      if (/\b503\b/.test(message.text()) && url.endsWith("/api/video/livekit-token")) return say(who, "video token refused", "expected: this run has no video service");
      errors.push(`${who}: ${message.text().slice(0, 200)} ${url}`);
    });
  };
  let pictures = 0;
  const picture = async (target: Page, name: string) => {
    pictures += 1;
    const file = `${String(pictures).padStart(2, "0")}-${name}.png`;
    expect.soft(await target.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${file}: no sideways scroll`).toBeLessThanOrEqual(0);
    await target.screenshot({ path: `${OUT}/${file}`, fullPage: true });
    say("picture", file);
  };
  const windowFor = async (who: string, width: number) => {
    const context = await browser.newContext({ viewport: { width, height: 844 } });
    const opened = await context.newPage();
    watch(who, opened);
    return opened;
  };
  const miles = (target: Page) => target.getByTestId("miles-concierge").filter({ visible: true });
  const openMiles = async (target: Page) => {
    await expect(async () => {
      if ((await miles(target).getAttribute("data-open")) !== "true") await miles(target).getByTestId("miles-toggle").click();
      await expect(miles(target)).toHaveAttribute("data-open", "true", { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
  };
  /** Presses every Miles button on this screen except the hand-off, and writes down each answer. */
  const tapButtons = async (who: string, target: Page) => {
    const scope = miles(target);
    await expect(scope.getByTestId("miles-buttons")).toBeVisible();
    const buttons = await scope.getByTestId("miles-buttons").locator("button").evaluateAll((all) => all.map((each) => ({ id: each.getAttribute("data-testid")!.replace("miles-button-", ""), label: each.textContent || "", height: each.getBoundingClientRect().height })));
    for (const { id, label, height } of buttons) {
      expect.soft(height, `${who}: the ${label} button is at least 44 px`).toBeGreaterThanOrEqual(44);
      if (id === "person") continue;
      const answer = scope.getByTestId("miles-answer");
      const before = (await answer.count()) ? await answer.innerText() : "";
      await expect(async () => {
        await scope.getByTestId(`miles-button-${id}`).click();
        await expect(answer).toBeVisible({ timeout: 5_000 });
        expect(await answer.innerText()).not.toBe(before);
      }).toPass({ timeout: 30_000 });
      say(who, `tapped "${label}"`, await answer.innerText());
    }
  };
  const typeQuestion = async (who: string, target: Page, question: string, expected: RegExp) => {
    const scope = miles(target);
    const answer = scope.getByTestId("miles-answer");
    await expect(async () => {
      await scope.getByTestId("miles-question").fill(question);
      await scope.getByTestId("miles-ask-send").click();
      await expect(answer).toContainText(expected, { timeout: 8_000 });
    }).toPass({ timeout: 40_000 });
    say(who, `typed "${question}"`, await answer.innerText());
  };
  const askAPerson = async (who: string, target: Page, note: string) => {
    const scope = miles(target);
    await expect(async () => {
      await scope.getByTestId("miles-button-person").click();
      await expect(scope.getByTestId("miles-note")).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    await scope.getByTestId("miles-note").fill(note);
    await scope.getByTestId("miles-send").click();
    await expect(scope.getByTestId("miles-answer")).toContainText(/reply here by/);
    say(who, `asked for a person: "${note}"`, await scope.getByTestId("miles-answer").innerText());
  };
  /** A client's ask sits in the event inbox (with its owner's name); an attendee's sits on the crew's run of show. */
  const answerAsk = async (who: string, desk: Page, note: string, reply: string, owner: "scooter" | "host", name?: string) => {
    const row = desk.getByTestId("ask-row").filter({ hasText: note });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(row).toHaveAttribute("data-owner", owner);
    say(who, `sees the ask "${note}"`, await row.getByTestId("ask-owner").innerText());
    await row.getByTestId("ask-reply").fill(reply);
    if (name) await row.getByTestId("ask-replied-by").fill(name);
    await row.getByTestId("ask-reply-send").click();
    say(who, "answered it", reply);
  };
  const text = async (target: Locator) => (await target.innerText()).trim();

  watch("operator", page);
  let phone: Awaited<ReturnType<typeof producerPhone>> | undefined;
  let stopped = false;
  const allowMilesAgain = async () => {
    await gotoAndAssert(phone!.page, "/app/settings");
    const panel = phone!.page.getByTestId("miles-ai-panel");
    await panel.getByTestId("miles-stop-button").click();
    await expect(panel).toHaveAttribute("data-stopped", "false");
    stopped = false;
  };

  try {
    // 1. The operator builds the TEST event: three parts, a client, starting now.
    const name = `TEST Rehearsal ${Date.now()}`;
    await loginAsOperator(page, "/app/templates");
    const templateName = `TEST three part ${Date.now()}`;
    await page.getByTestId("template-name").fill(templateName);
    await page.getByTestId("template-description").fill("Welcome, talk, questions.");
    await page.getByTestId("template-duration").fill("60");
    await page.getByTestId("template-sessions").fill("Welcome | 10\nMain talk | 35\nQ&A | 15");
    await page.getByTestId("save-template-submit").click();
    await expect(page.getByTestId("template-saved")).toContainText(templateName);
    const templateId = (await page.locator('[data-testid^="template-template-"]').first().getAttribute("data-testid"))!.replace(/^template-/, "");
    await page.getByTestId(`use-template-${templateId}`).click();
    await expect(page).toHaveURL(/\/app\/events\/new\?template=/);
    await page.getByTestId("create-event-name").fill(name);
    await page.locator('[name="clientName"]').fill(`TEST Client ${Date.now()}`);
    await page.getByTestId("when-now").check();
    await page.getByTestId("create-event-submit").click();
    await expect(page).toHaveURL(/\/venue\/[a-z0-9-]+\/lobby\?created=1/);
    const eventId = new URL(page.url()).pathname.split("/")[2];
    say("operator", `created "${name}"`, "three parts: Welcome 10, Main talk 35, Q&A 15; starts now");

    // 2. The producer's phone turns alerts on.
    phone = await producerPhone();
    await gotoAndAssert(phone.page, "/production-access/owner?next=/app/settings");
    await phone.page.getByLabel(/owner master password/i).fill(process.env.E2E_OWNER_PASSWORD || process.env.OWNER_MASTER_ACCESS_PASSWORD || requiredDay1Default("OWNER_MASTER_ACCESS_PASSWORD"));
    await phone.page.getByRole("button", { name: /enter owner workspace/i }).click();
    await expect(phone.page).toHaveURL(/\/app\/settings$/);
    await phone.page.getByTestId("phone-alerts-on").click();
    await expect(phone.page.getByTestId("phone-alerts-result")).toContainText("Alerts are on for this phone.");
    await phone.page.getByTestId("phone-alerts-test").click();
    await expect.poll(() => phone!.received.length).toBe(1);
    say("producer phone", "turned alerts on and sent a test", await text(phone.page.getByTestId("phone-alerts-result")));

    // 3. The speaker arrives on a phone, ten minutes before.
    const speaker = await windowFor("speaker", 390);
    await grantSpecialGuestAccess(speaker, "speaker", eventId);
    await gotoAndAssert(speaker, `/speaker/events/${eventId}`);
    await speaker.getByTestId("guest-name").fill("TEST Speaker");
    await speaker.getByTestId("guest-company").fill("TEST Company");
    await speaker.getByTestId("guest-title").fill("Founder");
    await speaker.getByTestId("guest-identity-submit").click();
    await expect(speaker.getByTestId("speaker-portal-shell")).toContainText("TEST Speaker");
    say("speaker", "signed in by name on their own link");
    await openMiles(speaker);
    await tapButtons("speaker", speaker);
    await typeQuestion("speaker", speaker, "Where do I wait before my talk?", /reply here by/);
    await picture(speaker, "speaker-miles-390");
    await gotoAndAssert(speaker, `/speaker/events/${eventId}/tech-check`);
    await speaker.getByRole("button", { name: "Browser + network" }).click();
    await speaker.getByTestId("record-tech-check").click();
    await expect(speaker.getByTestId("speaker-tech-check-recorded")).toBeVisible();
    say("speaker", "ran and recorded the tech check", await text(speaker.getByTestId("speaker-tech-check-recorded")));
    await gotoAndAssert(speaker, `/speaker/events/${eventId}/green-room`);
    await expect(speaker.getByTestId("speaker-green-room")).toBeVisible();
    await expect(speaker.getByTestId("guest-room-video-message")).toHaveText("Video is not available right now. Try again in a moment.", { timeout: 30_000 });
    await picture(speaker, "speaker-green-room-390");

    // 4. The crew writes the speaker's cue cards.
    const crew = await windowFor("crew console", 390);
    await grantCrewAccess(crew, "producer", eventId);
    await gotoAndAssert(crew, `/crew/events/${eventId}`);
    const speakerRow = crew.getByTestId(/^speaker-row-/).first();
    await expect(speakerRow).toContainText("TEST Speaker");
    const speakerId = (await speakerRow.getAttribute("data-testid"))!.replace("speaker-row-", "");
    await crew.getByTestId(`speaker-cue-editor-${speakerId}`).locator("summary").click();
    await crew.getByTestId(`cue-cards-input-${speakerId}`).fill("Open | Thank the host, 20 seconds\nStory | The night the servers went down\nClose | Ask for questions");
    await crew.getByTestId(`save-cue-deck-${speakerId}`).click();
    await expect(speakerRow).toContainText("v1 live");
    say("crew", "saved three cue cards for the speaker", "v1 live");
    await gotoAndAssert(speaker, `/speaker/events/${eventId}/teleprompter`);
    await expect(speaker.getByTestId("speaker-teleprompter")).toHaveAttribute("data-hydrated", "true");
    await expect(speaker.getByTestId("teleprompter-card-title")).toHaveText("Open");
    await speaker.getByTestId("teleprompter-next").click();
    await expect(speaker.getByTestId("teleprompter-card-title")).toHaveText("Story");
    say("speaker", "read the teleprompter and moved to card 2", "Story");
    await picture(speaker, "speaker-teleprompter-390");
    // The speaker is named on Main talk, so their page has a slot that can say "You're on now".
    await gotoAndAssert(page, `/app/events/${eventId}/run-of-show`);
    const mainTalk = page.locator('[data-testid^="ros-segment-"]').filter({ has: page.getByRole("heading", { name: "Main talk" }) });
    await mainTalk.locator("summary").click();
    await mainTalk.locator(`[data-testid^="segment-speaker-"][data-testid$="-${speakerId}"]`).check();
    await mainTalk.locator('[data-testid^="segment-people-save-"]').click();
    await expect(mainTalk.getByTestId("ros-segment-people")).toContainText("TEST Speaker");
    say("operator", "named the speaker on Main talk", "TEST Speaker");

    // 5. An attendee registers and comes in.
    const attendee = await windowFor("attendee", 390);
    await gotoAndAssert(attendee, `/events/${eventId}/register`);
    await attendee.locator('[name="name"]').fill("TEST Attendee");
    await attendee.getByTestId("registration-form").locator('[name="email"]').fill(`test-attendee-${Date.now()}@example.com`);
    await attendee.locator('[name="company"]').fill("TEST Company");
    await attendee.getByRole("button", { name: /submit registration/i }).click();
    await expect(attendee).toHaveURL(/\/lobby\?registered=1/);
    say("attendee", "registered and reached the lobby");
    await gotoAndAssert(attendee, `/venue/${eventId}/stage`);
    await openStageChat(attendee);
    await openMiles(attendee);
    await picture(attendee, "attendee-stage-390");

    // 6. The client opens their page.
    await gotoAndAssert(page, `/app/events/${eventId}`);
    const slug = (await page.locator(`a[href*="/client/"][href*="/events/${eventId}"]`).first().getAttribute("href"))!.match(/\/client\/([a-z0-9-]+)\/events\//)![1];
    const client = await windowFor("client", 320);
    await grantSpecialGuestAccess(client, "client", eventId);
    await gotoAndAssert(client, `/client/${slug}/events/${eventId}`);
    await expect(client.getByTestId("client-open-asks")).toContainText("You have no open asks.");
    say("client", "opened their page", await text(client.getByTestId("show-now-next")));
    await picture(client, "client-before-320");

    // 7. The show caller runs the clock.
    const caller = await windowFor("show caller", 390);
    await grantCrewAccess(caller, "show_caller", eventId);
    await gotoAndAssert(caller, `/crew/events/${eventId}/run-of-show`);
    const clock = caller.getByTestId("show-clock");
    const segment = caller.getByTestId("show-clock-segment");
    await expect(async () => {
      if ((await clock.getAttribute("data-status")) === "idle") await caller.getByTestId("show-clock-start").click();
      await expect(clock).toHaveAttribute("data-status", "running", { timeout: 3_000 });
    }).toPass({ timeout: 20_000 });
    await expect(segment).toHaveText("Welcome");
    say("show caller", "started the clock", "Welcome");
    await caller.getByTestId("show-clock-pause").click();
    await expect(clock).toHaveAttribute("data-status", "paused");
    await caller.getByTestId("show-clock-resume").click();
    await expect(clock).toHaveAttribute("data-status", "running");
    say("show caller", "paused and resumed", "running");
    await caller.getByTestId("show-clock-advance").click();
    await caller.getByTestId("show-clock-advance-confirm").click();
    await expect(segment).toHaveText("Main talk");
    say("show caller", "pressed Next, then confirmed", "Main talk");
    await picture(caller, "show-caller-clock-390");

    // 8. A live cue reaches the speaker's screen.
    await gotoAndAssert(crew, `/crew/events/${eventId}`);
    await crew.getByTestId(`speaker-cue-editor-${speakerId}`).locator("summary").click();
    await crew.getByTestId(`live-cue-input-${speakerId}`).fill("TEST cue: wrap in 2 minutes");
    await crew.getByTestId(`push-live-cue-${speakerId}`).click();
    await expect(speaker.getByTestId("live-cue-banner")).toContainText("wrap in 2 minutes", { timeout: 20_000 });
    say("speaker", "saw the live cue arrive without reloading", await text(speaker.getByTestId("live-cue-banner")));
    await picture(speaker, "speaker-live-cue-390");
    await gotoAndAssert(speaker, `/speaker/events/${eventId}`);
    await expect(speaker.getByTestId("speaker-your-slot")).toContainText("You're on now");
    say("speaker", "opened their page during their part", await text(speaker.getByTestId("speaker-your-slot")));

    // 9. Buttons and typed questions, during the show.
    await client.reload();
    await expect(client.getByTestId("show-now-next")).toContainText("Live now");
    say("client", "reloaded mid-show", await text(client.getByTestId("show-now-next")));
    await tapButtons("client", client);
    await typeQuestion("client", client, "Is the recording on?", /reply here by/);
    await picture(client, "client-miles-320");
    await gotoAndAssert(attendee, `/venue/${eventId}/help`);
    await tapButtons("attendee", attendee);
    await typeQuestion("attendee", attendee, "Is there a break?", /reply here by/);
    await picture(attendee, "attendee-miles-390");
    await openMiles(caller);
    await tapButtons("show caller", caller);

    // 10. The hand-off: the client wants a person, the producer's phone rings, the team answers in the inbox.
    const note = "TEST: can we add five minutes to the talk?";
    const before = phone.received.length;
    const tapped = Date.now();
    await askAPerson("client", client, note);
    await expect.poll(() => phone!.received.slice(before).some((push) => push.payload.includes("add five minutes")), { timeout: 60_000, intervals: [100] }).toBe(true);
    say("producer phone", `alert arrived ${Math.round((Date.now() - tapped) / 100) / 10} s after the client's tap`, phone.received.slice(before).map((push) => JSON.parse(push.payload).body).join(" / "));
    await gotoAndAssert(page, `/app/events/${eventId}/inbox`);
    await answerAsk("operator inbox", page, note, "TEST reply: yes, take five.", "scooter", "Scooter (TEST)");
    await expect(client.getByTestId("miles-ask-reply").filter({ hasText: "take five" })).toBeVisible({ timeout: 30_000 });
    say("client", "saw the reply on their page without reloading", await text(client.getByTestId("miles-ask-reply").filter({ hasText: "take five" })));
    await picture(client, "client-reply-320");

    // 11. The stop switch, mid-show, with the clock still running.
    await gotoAndAssert(page, "/app/capacity");
    const panel = page.getByTestId("miles-ai-panel");
    await panel.getByTestId("miles-stop-button").click();
    await expect(panel).toHaveAttribute("data-stopped", "true");
    stopped = true;
    say("operator", "pressed Stop Miles's AI", await text(panel.getByTestId("miles-ai-state")));
    await picture(page, "operator-stopped");
    await typeQuestion("client", client, "When does the talk end?", /Typed answers are paused right now/);
    await tapButtons("client", client);
    await askAPerson("attendee", attendee, "TEST: I cannot hear the stage.");
    await gotoAndAssert(caller, `/crew/events/${eventId}/run-of-show`);
    await answerAsk("show caller", caller, "I cannot hear the stage", "TEST reply: press the speaker button on the player.", "host");
    await expect(attendee.getByTestId("miles-ask-reply").filter({ hasText: "speaker button" })).toBeVisible({ timeout: 30_000 });
    say("attendee", "got a person's answer with the AI stopped", "TEST reply: press the speaker button on the player.");
    await picture(attendee, "attendee-after-stop-390");
    await expect(clock).toHaveAttribute("data-status", "running");
    say("show caller", "clock still running after the stop", await text(segment));
    await allowMilesAgain();
    say("owner", "allowed Miles's AI again", "only the owner can");

    // 12. End the show.
    await gotoAndAssert(crew, `/crew/events/${eventId}`);
    const endCard = crew.locator('section[data-testid="end-show-control"]');
    await endCard.getByTestId("end-show-button").click();
    await expect(endCard).toHaveAttribute("data-show-ended", "true");
    say("crew", "ended the show", await text(endCard.getByTestId("end-show-ended-badge")));
    await picture(crew, "crew-ended-390");
    await gotoAndAssert(client, `/client/${slug}/events/${eventId}/reports`);
    await picture(client, "client-report-320");
    // Nothing still says the show is on: the run had segments left on the clock when the crew ended it.
    await expect(client.getByTestId("show-now")).toContainText("The show is over");
    await expect(client.getByTestId("show-next")).toContainText("Nothing after this");
    await expect(client.getByTestId("show-now-next")).not.toContainText("Live now");
    await expect(client.getByTestId("client-ros-now")).toHaveCount(0);
    await gotoAndAssert(speaker, `/speaker/events/${eventId}/teleprompter`);
    await expect(speaker.getByTestId("show-clock")).toHaveAttribute("data-status", "ended");
    await gotoAndAssert(speaker, `/speaker/events/${eventId}`);
    await expect(speaker.getByTestId("speaker-your-slot")).toContainText("You were on at");
    await expect(speaker.getByTestId("speaker-your-slot")).not.toContainText("You're on now");
    await picture(speaker, "speaker-after-end-390");
    await gotoAndAssert(attendee, `/venue/${eventId}/run-of-show`);
    await expect(attendee.locator("body")).toContainText("The show is over");
    await expect(attendee.locator('[data-run-of-show-state="now"]')).toHaveCount(0);
    await gotoAndAssert(crew, `/crew/events/${eventId}/run-of-show`);
    await expect(crew.getByTestId("show-clock")).toHaveAttribute("data-status", "ended");
    await expect(crew.locator("body")).not.toContainText("On now");
    say("everyone", "after the end, no window says the show is on", "client, speaker, attendee, crew");

    // 12b. The owner reads what Miles kept from the client's note, then deletes it (this run's TEST client only).
    const owner = await windowFor("owner", 320);
    await owner.goto("/production-access/owner");
    await owner.getByLabel(/owner master password/i).fill(process.env.E2E_OWNER_PASSWORD || process.env.OWNER_MASTER_ACCESS_PASSWORD || requiredDay1Default("OWNER_MASTER_ACCESS_PASSWORD"));
    await owner.getByRole("button", { name: /enter owner workspace/i }).click();
    await owner.waitForURL(/\/app/);
    await gotoAndAssert(owner, "/app/owner/miles-memory");
    // The header button shows its whole label on the narrowest phone.
    expect(await owner.getByTestId("sidebar-menu").evaluate((button) => button.scrollWidth <= button.clientWidth)).toBe(true);
    const kept = owner.locator('[data-testid^="miles-memory-client-"]').filter({ hasText: name });
    await expect(kept).toContainText(note);
    say("owner", "read what Miles kept", await text(kept));
    const widths = [320, 390];
    for (const width of widths) {
      await owner.setViewportSize({ width, height: 844 });
      await picture(owner, `owner-memory-notes-${width}`);
    }
    await kept.getByRole("link", { name: "Delete these notes" }).click();
    const confirm = owner.getByTestId("miles-memory-confirm");
    await expect(confirm).toContainText("This cannot be undone.");
    for (const width of widths) {
      await owner.setViewportSize({ width, height: 844 });
      for (const control of [confirm.getByTestId("miles-memory-yes"), confirm.getByRole("link", { name: "Keep them" })]) {
        expect((await control.boundingBox())!.height, `memory delete at ${width}: 44 px`).toBeGreaterThanOrEqual(43.5);
      }
      await picture(owner, `owner-memory-confirm-${width}`);
    }
    await confirm.getByTestId("miles-memory-yes").click();
    await expect(owner.getByTestId("miles-memory-result")).toHaveAttribute("data-result", "forgotten");
    await expect(kept).toHaveCount(0);
    say("owner", "pressed Yes, delete", await text(owner.getByTestId("miles-memory-result")));
    await picture(owner, "owner-memory-deleted-390");

    // 13. The morning report, written out and not sent.
    const event = await ensureRuntimeEvent(eventId);
    const facts = await morningFacts(event!, Date.now());
    expect(facts, "the show recorded enough for a report").toBeTruthy();
    const template = templateFor("morning_report")!;
    writeFileSync(`${OUT}/morning-report.txt`, [
      "NOT SENT. Written by the rehearsal from its own TEST event.",
      "",
      `Subject: ${fillTemplate(template.subject, facts!.client)}`,
      "",
      fillTemplate(template.body, facts!.client),
      "",
      MILES_STANDING_LINE,
      "",
      "--- The producer's recap ---",
      "",
      facts!.recap,
      "",
    ].join("\n"));
    say("morning report", "rendered to morning-report.txt, not sent", fillTemplate(template.subject, facts!.client));

    expect.soft(errors, "no page threw and no console error on any window").toEqual([]);
    say("end", `${pictures} pictures; ${errors.length} page or console errors`, errors.join(" / "));
  } finally {
    writeFileSync(`${OUT}/rehearsal-log.md`, ["# Miles rehearsal log", "", `Run started ${new Date(started).toISOString()}. Local server, local data, no model, no mail key.`, "", "| Time | Who | Did | Saw |", "| --- | --- | --- | --- |", ...log, ""].join("\n"));
    if (stopped) await allowMilesAgain().catch(() => {});
    await phone?.close();
  }
});
