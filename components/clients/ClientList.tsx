import Link from "next/link";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { SectionCard } from "@/components/shared/SectionCard";
import { EmptyState } from "@/components/shared/EmptyState";
import { RuntimeSchemaStop } from "@/components/system/RuntimeSchemaStop";
import { SubmitOnce } from "@/components/forms/SubmitOnce";
import { archiveClientAction, createClientAction, restoreClientAction } from "@/lib/actions/eventWorkspaceActions";
import { getRuntimeSchemaStatus, listClientRecords, listEventRecords } from "@/services/events/eventRepository";

/** Real clients only. This form is the one way to create a client (the create-event page can also name a new one). */
export async function ClientList({ createdClientId, archivedClientId, restoredClientId, error }: { createdClientId?: string; archivedClientId?: string; restoredClientId?: string; error?: string }) {
  const [schema, everyClient, events] = await Promise.all([getRuntimeSchemaStatus(), listClientRecords(), listEventRecords({ includeArchived: true })]);
  const clients = everyClient.filter((client) => client.status !== "archived");
  const archived = everyClient.filter((client) => client.status === "archived");
  const nameOf = (id: string) => everyClient.find((client) => client.id === id)?.name || id;
  return (
    <div className="space-y-6">
      {archivedClientId ? <p className="rounded-2xl border border-slate-200 bg-slate-100 p-4 text-sm font-bold text-slate-800 [overflow-wrap:anywhere]" data-testid="client-archived-notice">{nameOf(archivedClientId)} is archived. Restore it from the fold below.</p> : null}
      {restoredClientId ? <p className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-bold text-emerald-800 [overflow-wrap:anywhere]" data-testid="client-restored-notice">{nameOf(restoredClientId)} is back in your clients.</p> : null}
      {!schema.ok ? <RuntimeSchemaStop status={schema} /> : null}
      {createdClientId ? <p className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-bold text-emerald-800" data-testid="client-created-notice">Client {createdClientId} created.</p> : null}
      {error ? <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800">{error}</p> : null}
      <SectionCard title="New client" eyebrow="Clients">
        <form className="grid gap-3 md:grid-cols-2" action={createClientAction} data-testid="create-client-form">
          <input type="hidden" name="returnTo" value="/app/clients" />
          <label className="text-sm font-medium text-slate-700">
            Client name
            <input className="mt-1 w-full rounded-xl border border-slate-200 p-2" name="name" required aria-label="Client name" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Industry
            <input className="mt-1 w-full rounded-xl border border-slate-200 p-2" name="industry" aria-label="Industry" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Primary contact name
            <input className="mt-1 w-full rounded-xl border border-slate-200 p-2" name="primaryContactName" aria-label="Primary contact name" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Primary contact email
            <input className="mt-1 w-full rounded-xl border border-slate-200 p-2" name="primaryContactEmail" type="email" aria-label="Primary contact email" />
          </label>
          <button className="md:col-span-2 rounded-xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white" type="submit" disabled={!schema.ok} data-testid="create-client-submit">Create client</button>
        </form>
      </SectionCard>
      <SectionCard title="Clients" eyebrow="Agency portfolio">
        {clients.length === 0 ? (
          <EmptyState title={archived.length ? "No active clients" : "No clients yet"} body="West Peek's own Rooms need no client. Add one here, or type a new client name when you create a planned event." />
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {clients.map((client) => {
              const clientEvents = events.filter((event) => event.clientId === client.id);
              return (
                <div key={client.id} className="flex flex-col gap-2 [overflow-wrap:anywhere]">
                  <Link href={`/app/clients/${client.id}`} className="grow rounded-2xl border border-slate-200 p-4 hover:bg-slate-50" data-testid={`client-card-${client.id}`}>
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="min-w-0 font-semibold text-slate-950">{client.name}</h3>
                      <span className="shrink-0 [overflow-wrap:normal]"><StatusBadge status={client.status} /></span>
                    </div>
                    <p className="mt-1 text-sm text-slate-500">{client.industry || "Industry not set"}</p>
                    <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
                      <div className="rounded-xl bg-slate-50 p-3"><strong>{clientEvents.length}</strong><br />events</div>
                      <div className="rounded-xl bg-slate-50 p-3"><strong>{clientEvents.filter((event) => event.status === "live").length}</strong><br />live</div>
                    </div>
                    <p className="mt-3 text-xs text-slate-500">{client.primaryContactName || "No contact yet"}{client.primaryContactEmail ? ` · ${client.primaryContactEmail}` : ""}</p>
                  </Link>
                  <form action={archiveClientAction}>
                    <input type="hidden" name="clientId" value={client.id} />
                    <SubmitOnce className="min-h-11 rounded-full border border-slate-200 px-4 text-xs font-bold text-slate-700">Archive</SubmitOnce>
                  </form>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
      {archived.length ? (
        <details className="rounded-3xl border border-slate-200 bg-white px-4" data-testid="archived-clients-fold">
          <summary className="flex min-h-12 cursor-pointer items-center text-sm font-bold">Archived clients ({archived.length})</summary>
          <ul className="mb-4 space-y-3">
            {archived.map((client) => (
              <li key={client.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-50 p-3" data-testid={`archived-client-${client.id}`}>
                <Link href={`/app/clients/${client.id}`} className="flex min-h-11 min-w-0 items-center text-sm font-semibold underline [overflow-wrap:anywhere]">{client.name}</Link>
                <form action={restoreClientAction}>
                  <input type="hidden" name="clientId" value={client.id} />
                  <SubmitOnce className="min-h-11 rounded-full border border-slate-200 bg-white px-4 text-xs font-bold">Restore</SubmitOnce>
                </form>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
