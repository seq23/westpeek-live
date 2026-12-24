import { redirect } from "next/navigation";
import { MilesMemoryScreen } from "@/components/owner/MilesMemoryScreen";
import { getWorkspaceActor } from "@/lib/auth/workspaceActor";

export const dynamic = "force-dynamic";

export default async function MilesMemoryPage({ searchParams }: { searchParams?: Promise<{ confirm?: string; result?: string }> }) {
  const actor = await getWorkspaceActor();
  if (actor?.kind !== "owner") redirect(actor ? "/production-access/launchpad" : "/production-access/owner?next=%2Fapp%2Fowner%2Fmiles-memory");
  const query = searchParams ? await searchParams : undefined;
  return <MilesMemoryScreen confirm={query?.confirm} result={query?.result} />;
}
