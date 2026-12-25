#!/usr/bin/env bash
# Undo one fix (MUTATION), run its test, and pass only if the test goes red for a real assertion.
set -uo pipefail
BASE=ec7f61e
back() { for f in "$@"; do git checkout "$BASE" -- ":(literal)$f" || exit 2; done; }
e2e() { WALK_RUN=1 WALK_VIEWPORT=phone npx playwright test tests/e2e/walk/studio-walk.spec.ts --project="walk-$1" -g "$2" --reporter=list; }
unit() { npx vitest run "tests/unit/$1" ${2:+-t "$2"}; }
case "$MUTATION" in
  chips) back components/owner/ConsoleSection.tsx; run() { e2e chromium "owner console"; } ;;
  copy-colour) back components/command/commandChrome.ts; run() { e2e chromium "owner console"; } ;;
  sideways) back app/globals.css; export WPL_WALK_HTTP_COOKIES=1; run() { e2e webkit "owner console"; } ;;
  speaker-refusal) back lib/actions/guestActions.ts; run() { e2e chromium "speaker page"; } ;;
  backstage-error) back 'app/speaker/events/[eventId]/backstage/page.tsx'; run() { e2e chromium "speaker page"; } ;;
  tech-check) back components/testing/BrowserDiagnosticsPanel.tsx; run() { e2e chromium "tech check"; } ;;
  stage) back components/video/AttendeeStageControls.tsx; run() { e2e chromium "on stage"; } ;;
  signed-out) sed -i 's/^  if (!isProtectedPath(pathname)) return NextResponse.next();/  return NextResponse.next();/' middleware.ts; run() { e2e chromium "turned away"; } ;;
  owner-replay-row) back components/owner/OwnerConsole.tsx; run() { e2e chromium "ended show"; } ;;
  recording-note) back components/venue/ReplayRecordingStatusPanel.tsx 'app/venue/[eventId]/replay/page.tsx'; run() { e2e chromium "ended show"; } ;;
  replay-words) back components/venue/EventEndedState.tsx components/venue/PublicEventPage.tsx components/venue/VenueStateNotice.tsx components/venue/ReplayCenter.tsx; run() { unit replayHonesty.test.ts; } ;;
  networking-camera) sed -i '/if (!navigator.mediaDevices?.getUserMedia) { setDenied(true); return; }/d' components/venue/SpeedNetworkingLive.tsx; run() { unit deviceFailureWords.test.ts "camera support"; } ;;
  video-room-words) back components/video/LiveKitRoomShell.tsx; run() { unit deviceFailureWords.test.ts "video room"; } ;;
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
