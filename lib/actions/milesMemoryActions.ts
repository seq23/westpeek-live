"use server";

import { redirect } from "next/navigation";
import { getWorkspaceActor } from "@/lib/auth/workspaceActor";
import { forgetClient } from "@/services/miles/clientMemory";

/** The "Yes, delete" button. The server checks who is asking; the form only names the client. */
export async function forgetClientAction(formData: FormData) {
  const outcome = await forgetClient(String(formData.get("clientId") || ""), await getWorkspaceActor());
  redirect(`/app/owner/miles-memory?result=${outcome.status}`);
}
