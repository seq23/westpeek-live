"""One undo at a time, endedShow.test.ts alone; each file is put back from the saved text."""
import os
import re
import subprocess

ROOT = os.getcwd()
REPO = "services/events/eventRepository.ts"
SHOW = "services/run-of-show/eventShow.ts"
PROG = "services/run-of-show/showProgress.ts"

MUTATIONS = [
    ("the end time is read from updatedAt again", SHOW,
     "const endedAt = event.endedAt ? Math.min(at, Date.parse(event.endedAt)) : undefined;",
     "const endedAt = Math.min(at, Date.parse(event.updatedAt));"),
    ("a later status change moves the end time", REPO,
     "  if (event.endedAt) return event.endedAt;\n  return !isEndedStatus(event.status) && (next === \"ended\" || event.status === \"live\") ? new Date().toISOString() : undefined;",
     "  return new Date().toISOString();"),
    ("setting the event live again keeps the old end", REPO,
     "  if (!isEndedStatus(next)) return undefined;",
     "  if (!isEndedStatus(next)) return event.endedAt;"),
    ("an old event falls back to updatedAt", SHOW,
     "const endedAt = event.endedAt ? Math.min(at, Date.parse(event.endedAt)) : undefined;",
     "const endedAt = Math.min(at, Date.parse(event.endedAt ?? event.updatedAt));"),
    ("an old event with no mark or press is judged anyway", PROG,
     "const noRecord = endedAt === undefined && !progress.segments.some((run) => run.decidedBy === \"mark\" || started(run));",
     "const noRecord = false;"),
]

base = subprocess.run(["npx", "vitest", "run", "tests/unit/endedShow.test.ts", "--reporter=dot"], cwd=ROOT, capture_output=True, text=True, timeout=600)
print("unmutated: exit", base.returncode, [l.strip() for l in re.sub(r"\x1b\[[0-9;]*m", "", base.stdout).splitlines() if re.match(r"\s*Tests\s", l)], flush=True)
if base.returncode:
    raise SystemExit(1)
weak = []

for name, rel, old, new in MUTATIONS:
    path = os.path.join(ROOT, rel)
    with open(path) as handle:
        original = handle.read()
    if original.count(old) != 1:
        print(f"SKIP (text not found once): {name}", flush=True)
        weak.append(name)
        continue
    try:
        with open(path, "w") as handle:
            handle.write(original.replace(old, new))
        run = subprocess.run(["npx", "vitest", "run", "tests/unit/endedShow.test.ts", "--reporter=verbose"], cwd=ROOT, capture_output=True, text=True, timeout=600)
        out = re.sub(r"\x1b\[[0-9;]*m", "", run.stdout + run.stderr)
        summary = [line.strip() for line in out.splitlines() if re.match(r"\s*Tests\s", line)]
        failed = sorted({line.strip() for line in out.splitlines() if re.match(r"\s*×", line)})
        print(f"{name}: exit {run.returncode} {summary}", flush=True)
        if run.returncode == 0 or not failed:
            weak.append(name)
        for line in failed:
            print(f"    {line}", flush=True)
    finally:
        with open(path, "w") as handle:
            handle.write(original)
print("done; stayed green or not applied:", weak, flush=True)
raise SystemExit(1 if weak else 0)
