import Link from "next/link";
import { forgetClientAction } from "@/lib/actions/milesMemoryActions";
import { findClientRecord } from "@/services/events/eventRepository";
import { getRuntimeStore } from "@/services/runtime/runtimeStoreFactory";

const RESULTS: Record<string, string> = {
  forgotten: "Deleted. Miles no longer remembers anything about that client.",
  nothing: "There was nothing to delete.",
  unavailable: "We could not reach Miles's notes, so we cannot say they were deleted. Look at the list below and try again.",
  refused: "Only the owner can delete these notes.",
};

async function read() {
  const store = getRuntimeStore();
  const ids = await store.listMilesMemoryClientIds();
  return Promise.all(ids.map(async (id) => ({
    id,
    name: (await findClientRecord(id).catch(() => undefined))?.name || id,
    notes: await store.listMilesClientMemory(id, 500),
  })));
}

const button = "inline-flex min-h-11 items-center justify-center rounded-full px-5 py-2 text-sm font-black";

/** What Miles remembers, one client at a time, with a delete that asks first. */
export async function MilesMemoryScreen({ confirm, result }: { confirm?: string; result?: string }) {
  const clients = await read().catch(() => undefined);
  return (
    <div className="space-y-4" data-testid="miles-memory">
      <h1 className="text-2xl font-black text-brand-black">What Miles remembers about clients</h1>
      <p className="text-sm text-brand-muted">Miles keeps what a client asked for, so their next event does not start from nothing. Deleting removes that client&rsquo;s notes only.</p>
      {result && RESULTS[result] ? <p className="rounded-2xl border border-brand-line p-3 text-sm font-black" data-testid="miles-memory-result" data-result={result}>{RESULTS[result]}</p> : null}
      {!clients ? <p className="rounded-2xl border border-brand-line p-3 text-sm" data-testid="miles-memory-unavailable">We could not read Miles&rsquo;s notes just now. Nothing was changed.</p> : null}
      {clients && !clients.length ? <p className="rounded-2xl border border-brand-line p-3 text-sm" data-testid="miles-memory-empty">Miles remembers nothing about any client.</p> : null}
      {clients?.map((client) => (
        <section key={client.id} className="rounded-2xl border border-brand-line p-4" data-testid={`miles-memory-client-${client.id}`}>
          <h2 className="break-words text-lg font-black text-brand-black">{client.name}</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {client.notes.map((note) => <li key={note.id} className="break-words"><span className="font-black">{note.eventName}:</span> {note.asked}</li>)}
          </ul>
          {confirm === client.id ? (
            <form action={forgetClientAction} className="mt-3 rounded-2xl border border-red-300 bg-red-50 p-3" data-testid="miles-memory-confirm">
              <input type="hidden" name="clientId" value={client.id} />
              <p className="text-sm font-black text-red-900">Delete everything Miles remembers about {client.name}? This cannot be undone.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="submit" className={`${button} bg-red-700 text-white`} data-testid="miles-memory-yes">Yes, delete</button>
                <Link href="/app/owner/miles-memory" className={`${button} border border-brand-black bg-white`}>Keep them</Link>
              </div>
            </form>
          ) : (
            <Link href={`/app/owner/miles-memory?confirm=${encodeURIComponent(client.id)}`} className={`${button} mt-3 border border-brand-black`} data-testid={`miles-memory-delete-${client.id}`}>Delete these notes</Link>
          )}
        </section>
      ))}
      <Link href="/app/owner" className="inline-flex min-h-11 items-center text-sm font-black underline">Back to the owner screen</Link>
    </div>
  );
}
