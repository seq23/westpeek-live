/**
 * A poll's request is ours to stop.
 *
 * WebKit reports a fetch that a page change cuts off as a page error ("due to access control
 * checks"), even though the code catches it. So every poll hands its request an abort signal, and
 * the request is aborted when the browser leaves the page (pagehide) or the component goes away.
 * Nothing new starts while the page is away; it reads again when the page comes back (pageshow, the
 * back button).
 *
 * A read must treat `signal.aborted` as "we stopped it", never as the server being out of reach.
 */
export function pagePoll(read: (signal: AbortSignal) => Promise<unknown>) {
  const inFlight = new Set<AbortController>();
  let away = false;
  let stopped = false;

  async function run() {
    if (away || stopped) return;
    const mine = new AbortController();
    inFlight.add(mine);
    try {
      await read(mine.signal);
    } finally {
      inFlight.delete(mine);
    }
  }

  const abortAll = () => {
    inFlight.forEach((controller) => controller.abort());
    inFlight.clear();
  };
  const leave = () => {
    away = true;
    abortAll();
  };
  const comeBack = () => {
    if (!away) return;
    away = false;
    void run();
  };
  window.addEventListener("pagehide", leave);
  window.addEventListener("pageshow", comeBack);

  return {
    run,
    stop() {
      stopped = true;
      abortAll();
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", comeBack);
    },
  };
}
