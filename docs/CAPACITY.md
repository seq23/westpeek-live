# Capacity — what the plans include, what runs out first, and what to buy next

Read off the provider dashboards on **16 September 2026**; the database rows were updated on
**31 October 2026** for the move from Supabase to Cloudflare D1 + R2 (6 Oct 2026, see
`SUPABASE_TO_CLOUDFLARE.md`). The numbers below are the same ones the
code uses: they live in `lib/capacity/capacityPlans.ts` and are imported everywhere else, so nothing
here is a retyped copy that can drift. The live readout is at **`/app/capacity`** (owner and
operator), linked from the operator launchpad under *Plans & capacity*.

## The plans

**Current LiveKit plan: Build ($0), since 2 Nov 2026** — downgraded from Ship because no event is
booked before January (events are sponsor-driven). **Switch back to Ship ≥7 days before the first real show** — Build's 60 transcode minutes cannot carry one 90-minute show. The product says so itself (owner, 10 Nov 2026: a trigger in the product, not a to-do list): see *The red banner* below.

| Plan | Cost | Included each month | Past the allowance |
| --- | --- | --- | --- |
| **LiveKit Build** (current) | $0 | **60 transcode minutes** (shared by stream import and recording) · 5,000 WebRTC participant-minutes · 100 concurrent connections · 2 concurrent imports · 2 concurrent exports · 60 track-egress minutes · downstream bandwidth **not listed (unknown)** | No overage billing listed: every allowance is a hard cap. Read from https://livekit.com/pricing.md on 2 Nov 2026 |
| **LiveKit Ship** (to switch back to) | $50/mo | **600 transcode minutes** · 150,000 WebRTC participant-minutes · 250 GB downstream · 1,000 concurrent connections | $0.02 / transcode minute (video) · $0.0005 / participant-minute · $0.12 / GB · concurrency is a ceiling, not a meter — the 1,001st connection is refused |
| **Cloudflare Workers Paid** | $5/mo | 10,000,000 requests · 30 s CPU per invocation · 128 variables per Worker | Requests bill per million; the variable cap is hard. We declare 49 variables and a validator holds the manifests at 60 |
| **Cloudflare Stream** | pay-as-you-go | nothing included | $5 per 1,000 minutes stored · $1 per 1,000 minutes delivered. Live input `westpeek-fallback` |
| **Cloudflare D1** (inside Workers Paid) | $0 extra | 5 GB storage · 25 billion rows read · 50 million rows written | Billed per extra million rows / GB; it never sleeps (no auto-pause) and Time Travel restores any minute of the last 30 days |
| **Cloudflare R2** (inside Workers Paid) | $0 extra | 10 GB-month · 1 M writes · 10 M reads · no egress fees | Billed per extra GB-month / million operations. Bucket `west-peek-live-assets` |
| **Cloudflare Workers AI** (inside Workers Paid) | $0 at our volume | 10,000 neurons a day free, shared across the account | $0.011 per 1,000 neurons past it. Miles typed questions (TEST events only): about 65 neurons each, so 25 guests asking five each is about 8,100 in a day; Miles stops itself at 9,000 a day and cannot see what else on the account has used. Networking goals: about 300 saves × 8 events ≈ 6,700 neurons a month ≈ $0.07; the code stops at 50,000 a month (≈ $0.55) and falls back to keywords |

LiveKit **Scale** is named in the module but its allowances were never read, so it reports
`unknown` rather than a made-up number; so does Build's downstream bandwidth. `livekitPlanFit()` in
`capacityPlans.ts` raises `LIVEKIT_PLAN_TOO_SMALL` for any scheduled event whose run time (start to
end) or registered audience passes a Build hard cap. The worked example and upgrade order below are
for **Ship**, the plan to be on for any real show.

## Every other service

`/app/capacity` also lists **every service in `docs/SETUP_AND_ACCOUNTS.md`** (GitHub, Workers, D1, R2,
DNS/Email Routing, Stream Live, LiveKit, StreamYard, Daily, Zoom, Google Meet, Resend), one row each,
worst first against a 90-minute, 200-person show: plan and cost, what is included, the first limit
that show reaches, and the price past it or "hard wall". The figures and their source URLs and read
dates live in `serviceCapacityRows()` in `capacityPlans.ts`; a plan nobody recorded (Google Meet on 2 Nov 2026) shows **plan not recorded**, never a borrowed
number. StreamYard, Zoom (Basic) and Resend are on their free plans (owner, 2 Nov 2026): before a real
show, Resend's 100 emails a day, Zoom Basic's 40-minute meetings and StreamYard Free's limits all need
an upgrade, like LiveKit. A unit test
fails if the page and the accounts table ever list different services.

## The red banner: an event the plans cannot carry

`eventPlanShortfalls()` in `capacityPlans.ts` is the one check. For each event still to run (not
ended, replayed or archived, end time not passed) it takes the run time (start to end) and the
registered audience (active attendee profiles, one per person) and names every service whose
recorded plan cannot carry it. A draft made from a request that is still waiting for approval, or
that was declined (spam included), is left out. Bring the request back and approve it and the draft
counts again. If the requests cannot be read, every draft counts.

| Service | Falls short when | Upgrade to |
| --- | --- | --- |
| LiveKit | Build: run time > 60 transcode minutes, audience > 100 connections, or audience × minutes > 5,000 (`livekitPlanFit()`) | Ship |
| Zoom (fallback rung 4) | Basic: run time > 40 minutes (Pro: 30 hours). The 100-participant cap is on every plan, so it is shown on `/app/capacity` but is not an upgrade trigger | Pro |
| Resend | Free: registered audience > 100 (one show-day reminder each, 100 a day) | Pro |
| StreamYard | Free, on any stage show (branding and unstated streaming limits). A Room has no StreamYard feed | a paid plan (Essential or Core) |

LiveKit's tier is the Settings value (or `LIVEKIT_TIER`). Zoom, Resend and StreamYard have no API
that reports a plan, so the owner's answer is recorded in `RECORDED_SERVICE_PLANS` (2 Nov 2026: all
free); after an upgrade, change that one value. `null` there means **plan not recorded**, which the
banner names rather than assuming the plan fits. Google Meet is a static link and is not checked.

Where it shows:
- **A thin red line at the top of every operator screen** — the `/app` shell (every `/app` page,
  event pages included), the crew console (where the show goes live) and the operator launchpad —
  one line naming the soonest event, its date in Central time, the days left and only the services
  that fall short, e.g. "⚠ Upgrade before Founders Night (Sat 9 Jan, in 60 days): LiveKit to Ship,
  Zoom to Pro, Resend to Pro, StreamYard to a paid plan. Open ›" (several events: "⚠ 2 events need
  upgrades first, the next is …"). "Open ›" goes to `/app/capacity`. The code `PLAN_TOO_SMALL` is a
  `data-code` attribute only. Nothing renders when every event fits.
- **`/app/capacity`** lists, under the banner, each event, each service and why, and how to clear it.
- **The event's readiness list** has a *Service plans* line from the same check.
- **The server** logs one line when an event is created, has its status set, is re-timed or restored,
  or gains the registration that pushes a new service over:
  `NOTICE [PLAN_TOO_SMALL] event=<id> services=<list> starts=<iso>` (`noticeEventPlanFit()`). The
  page that action lands on is server-rendered with the banner.
- **`/api/runtime/health`** carries `planFit: { ok, eventsNeedingUpgrade, services, notice }`. It is a
  notice: it never changes `ok` or the status code, and it names no event (the route is public).

Tests: `tests/unit/planUpgradeBanner.test.ts`.

## What each cliff means in practice

**Transcode minutes are the first cliff, and they are the only one a normal show gets near.** Every
minute of StreamYard feed pushed into a LiveKit ingress burns one transcode minute, whether five
people watch or five hundred. 600 a month is **about six and a half 90-minute shows** — and that
counts rehearsals, tech checks and the ingress somebody left publishing after the room emptied.

Work a typical show through all four:

> **A 90-minute show with 200 attendees.** Transcode: 90 minutes — 15% of the month's 600.
> Participant-minutes: 200 × 90 = 18,000 — 12% of 150,000. Downstream: a 1.5 Mbps stream to 200
> people for 90 minutes is roughly 200 GB… which is 80% of the 250 GB, and the one to watch on a
> big room. Concurrency: 200 against a 1,000 ceiling. Cloudflare: a few thousand requests against
> 10 million. D1: a few MB and well under 1% of the row allowances. **On these plans that show costs roughly nothing — the $50 and
> the $5 we were paying anyway.**

So the order the ceilings actually arrive in:

1. **Transcode minutes (600)** — hit by *doing many shows*, or by leaving ingresses publishing. Six
   or seven 90-minute shows a month is the limit. Overage is cheap ($0.02/min ≈ $1.80 for an extra
   90-minute show), so this is a bill, not a wall.
2. **Downstream bandwidth (250 GB)** — hit by *one big audience*. Two 200-person shows in a month
   will pass it. $0.12/GB, so a third such show adds roughly $24.
3. **Participant-minutes (150,000)** — needs about 1,650 attendee-hours a month. Far away.
4. **Concurrent connections (1,000)** — a hard wall, not a bill. A 1,001-person audience is turned
   away. Nothing we run is near it.
5. **D1 rows read / written** — a 500-attendee, 3-hour show is about 0.3% of the reads and 0.5% of
   the writes. Far away.
6. **Workers requests / CPU** — not reachable at our traffic. The real Workers constraint is the
   **variable cap**, which we manage in `deployment/cloudflare-required-secrets.json`.

## No auto-pause, so no keep-alive

Until 6 Oct 2026 the runtime store was Supabase Free, which paused a project after seven idle days,
and a daily keep-alive workflow kept it awake. D1 never pauses, so the keep-alive workflow, route and
service were deleted; `scripts/validate_capacity_and_keepalive_contract.js` fails if any of them comes
back. The database reading on `/app/capacity` is one real D1 read that writes and logs nothing.

## What to upgrade first, and when

| When this happens | Do this | Why |
| --- | --- | --- |
| Transcode minutes pass **450 (75%)** before the 20th | Nothing. Let it run over. | $0.02/min. A whole extra 90-minute show is $1.80 — cheaper than the next plan tier by two orders of magnitude. |
| We are booking **more than eight shows a month, every month** | Move LiveKit to **Scale**, and read its allowances into `capacityPlans.ts` on the way | At that rate the transcode and bandwidth overage together start to approach the tier difference. |
| Downstream passes **200 GB (80%)** with a show still to come | Nothing to change, but expect ~$0.12/GB on the invoice | Bandwidth is the one a big audience moves, and it is billed, not capped. |
| An audience is forecast over **800 concurrent** | Upgrade LiveKit **before** the show | 1,000 is a wall, not a bill. There is no graceful version of turning attendees away. |
| D1 storage passes **4 GB (80%)** | Archive or export old events' rows; the extra GB is billed, not refused | 5 GB is the included storage; a single database can grow to 10 GB. |
| Worker variables reach **60** | Delete what nothing reads; only then raise the budget toward the plan's 128 | `scripts/validate_worker_variable_budget.js` holds the line at 60 so a show-day secret always has a slot. |
| Cloudflare Stream appears on the bill at all | Nothing — check the live input is not recording when it should not be | Pay-as-you-go at $5/1,000 stored minutes; only a forgotten recording makes it visible. |

**The single upgrade to make first, if one has to be made: LiveKit, before an audience over 800.**
The database no longer needs one: D1 is inside the Workers plan already paid for, and Time Travel
gives the runtime store (the only thing here that cannot be rebuilt from the repo) 30 days of
point-in-time restore.

## Where a number cannot be read

LiveKit Cloud reports month-to-date transcode minutes, participant-minutes, bandwidth and the
concurrency peak **in its billing dashboard only** — the project API key cannot read them. The same
goes for Cloudflare's request counts and D1/R2 usage totals (they need an account API token the
Worker does not carry).

Those rows on `/app/capacity` say **unknown** and name the dashboard that knows. They never show a
zero. A zero on the 28th of a busy month reads as "600 minutes left", and that is the most expensive
thing this page could tell you.

What the readout *can* read live, and does, is the picture this instant, straight off LiveKit's
server API with the credentials the ingress provisioner already uses: **how many ingresses are
publishing right now** (each one burning a transcode minute a minute), how many participants are
connected against the 1,000 ceiling, and how many rooms are open.
