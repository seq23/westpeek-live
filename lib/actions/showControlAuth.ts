import { getWorkspaceActor, type WorkspaceActor } from "@/lib/auth/workspaceActor";
import { requireLiveEventControlAccessForRequest } from "@/lib/auth/liveControlRequestGuard";
import type { CrewAction } from "@/lib/auth/crewRolePermissions";

/**
 * A signed-in workspace person, or owner/operator/crew whose role may take the action. Shared by
 * every server action that calls the show (the run-of-show marks and the show clock) so the two
 * can never disagree about who may press.
 */
export async function requireShowControl(eventId: string, action: CrewAction): Promise<WorkspaceActor> {
  const actor = await getWorkspaceActor();
  if (actor) return actor;
  const auth = await requireLiveEventControlAccessForRequest(eventId, action);
  if (!auth.ok) throw new Error(auth.error);
  const role = auth.crewRole || auth.actorRole;
  return { kind: "user", id: `crew:${role}`, label: role.replaceAll("_", " "), role };
}
