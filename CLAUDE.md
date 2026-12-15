# CLAUDE.md — westpeek-live

Read these before changing anything:

1. `RUNBOOK.md` — what this repo is, standing rules, how to make, test, merge and deploy a change.
2. `docs/SETUP_AND_ACCOUNTS.md` — the outside accounts, domains/DNS, integrations and every secret
   name (never values), plus rollback.
3. `docs/WEST_PEEK_LIVE_OPERATOR_MANUAL_V3.md` — how to run an event, for each role. The app renders it
   at `/manual`; after editing it (or `docs/images/manual/`), run `node scripts/build_manual_assets.js`
   and commit the regenerated `lib/manual/manualSource.generated.ts` and `public/manual/images/`.
4. `docs/README.md` — the doc map: what is current, what is history in `docs/archive/`.

Rules that bite:
- Many root docs are read by validators in `scripts/`. Before moving or renaming a doc, grep `scripts/`
  and the root `_*.json` contracts for its file name. A new or moved `.md` needs a row in
  `docs/DOCS_CONSOLIDATION_MAP.md` (active) or `docs/archive/ARCHIVE_INDEX.md` (archived).
- Screenshots in the manual come from a local production build on demo data, never from production.
- The repo is public: no client names, no secret values, no access codes in any doc.

## Company brain

Read `~/Brains/west-peek.md` before any work (business facts, priorities, voice, settled decisions). New business facts go to the brain via Boss OS, not into this repo or memory. Repo how-tos stay in `docs/`.

## Docs first

Before using a library, framework, API or cloud service, read its current official docs for the version in this repo's lockfile or pins: the vendor's docs site, its `llms.txt` or `--help`; for Anthropic and Claude docs, the Claude Docs MCP when it is connected. Never write against memory of an API. Cite the doc URL in the PR body.
