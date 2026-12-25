#!/usr/bin/env bash
# Undo one fix (MUTATION), run its test, and pass only if the test goes red for a real assertion.
set -uo pipefail
BASE=36ef2140
e2e() { WALK_RUN=1 WALK_VIEWPORT=phone npx playwright test tests/e2e/walk/studio-walk.spec.ts --project=walk-chromium -g "$1" --reporter=list; }
stage() { npx playwright test tests/e2e/stage-link.spec.ts --project=mobile-chromium --reporter=list; }
unit() { npx vitest run "tests/unit/$1"; }
# A press that answers "done" and stores nothing: the walk must read the outcome, not the answer.
dead() { sed -i "/^export async function $1(/a\\  if (Date.now() > 0) return { ok: true, message: \"Done.\" };" lib/actions/milesActions.ts; }
case "$MUTATION" in
  footer-follows-show) git checkout "$BASE" -- components/video/StagePlayer.tsx || exit 2; run() { stage; } ;;
  stage-inline-onerror) sed -i 's/onError={onRoomError}/onError={(e) => onRoomError(e)}/' components/video/LiveKitIngressStagePlayer.tsx; run() { stage; } ;;
  stage-inline-onerror-unit) sed -i 's/onError={onRoomError}/onError={(e) => onRoomError(e)}/' components/video/LiveKitIngressStagePlayer.tsx; run() { unit livekitRoomProps.test.ts; } ;;
  networking-inline-onerror) sed -i 's/onError={onRoomError}/onError={(e) => onRoomError(e)}/' components/venue/SpeedNetworkingLive.tsx; run() { unit livekitRoomProps.test.ts; } ;;
  room-inline-onerror) sed -i 's/onError={onRoomError}/onError={(e) => onRoomError(e)}/' components/video/LiveKitRoomClient.tsx; run() { unit livekitRoomProps.test.ts; } ;;
  poll-hold) sed -i 's/ || Date.now() < leavingUntil) return;/) return;/' lib/ui/pagePoll.ts; run() { unit pagePoll.test.ts; } ;;
  miles-stop) dead setMilesStoppedAction; run() { e2e "ask box"; } ;;
  miles-approve) dead approveMilesTemplateAction; run() { e2e "Miles's emails"; } ;;
  miles-test) dead testMilesTemplateAction; run() { e2e "Miles's emails"; } ;;
  miles-reminders) dead setMilesRemindersAction; run() { e2e "Miles's emails"; } ;;
  lost-words) sed -i 's/lost={link === "lost"}/lost={false}/' components/video/LiveKitIngressStagePlayer.tsx; run() { stage; } ;;
  refused-words) sed -i 's/The stage has not connected. Reload the page to try again./Stage is getting ready. Live stream will begin shortly./' components/video/LiveKitIngressStagePlayer.tsx; run() { stage; } ;;
  *) echo "unknown mutation $MUTATION"; exit 2 ;;
esac
if git diff --quiet HEAD; then echo "NOTHING CHANGED by $MUTATION"; exit 2; fi
git diff --stat HEAD
run > run.log 2>&1
code=$?
tail -60 run.log
if [ "$code" = 0 ]; then echo "SURVIVED $MUTATION: the test stayed green"; exit 1; fi
if grep -qE "config.webServer|No tests found|Failed to compile" run.log; then echo "NOT PROVEN $MUTATION: red for the wrong reason"; exit 1; fi
if ! grep -qE "✘|×|AssertionError" run.log; then echo "NOT PROVEN $MUTATION: no failed test in the output"; exit 1; fi
echo "RED $MUTATION"
grep -nE "✘|×|Error:|Expected|Received" run.log | head -12
