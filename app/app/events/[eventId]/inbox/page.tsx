import { OperationalPersistencePanel } from "@/components/persistence/OperationalPersistencePanel";
import { ProductionInbox } from "@/components/production/ProductionInbox";
import { AsksPanel } from "@/components/miles/AsksPanel";
import { SafeSection } from "@/components/system/SafeSection";
import { ensureRuntimeEvent } from "@/services/events/runtimeEventOverlay";
export default async function ProductionInboxPage({ params }: { params: Promise<{ eventId: string }> }) {
  const resolvedParams = await params;
  await ensureRuntimeEvent(resolvedParams.eventId); return <main className="space-y-6"><SafeSection label="People waiting for an answer" render={() => AsksPanel({ eventId: resolvedParams.eventId, view: "workspace" })} /><OperationalPersistencePanel /><ProductionInbox eventId={resolvedParams.eventId} /></main>; }
