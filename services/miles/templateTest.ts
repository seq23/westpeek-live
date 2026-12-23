import { randomId } from "@/lib/security/portableCrypto";
import { isResendConfigured } from "@/lib/env";
import { sendMilesEmail } from "@/services/miles/milesEmail";
import { ownerEmail } from "@/services/miles/notifyOwner";
import { fillTemplate, templateFor } from "@/services/miles/templates";

/** Made-up facts, so a test never carries a real person's event. Also the preview on the Settings page. */
export const SAMPLE_FACTS: Record<string, string> = {
  event: "Sample Room",
  when: "7:00 PM EST today",
  start: "Sample Room starts at 7:00 PM EST today.",
  package: "logo on the holding slide and one on-stage mention.",
  figures: "Registered: 120\nCame in: 84\nChat messages: 41",
  timing: "5 segments ran on time.\nOpening panel: ran 3 min over.",
  replays: "No recording is ready to watch yet. If one is added, it will be on the replay page.",
};

/**
 * One TEST copy of a wording, approved or not, to Sequoia's address on the team list and nowhere
 * else. There is no address to pass in, on purpose.
 */
export async function sendTemplateTest(id: string): Promise<{ ok: boolean; message: string }> {
  const template = templateFor(id);
  if (!template) return { ok: false, message: "That is not one of Miles's emails." };
  const to = await ownerEmail("sequoia");
  if (!to) return { ok: false, message: "Sequoia has no address on the team list above, so there is nowhere to send the test." };
  const result = await sendMilesEmail({ id: randomId("test"), template: template.id, to, name: "Sequoia", subject: `TEST: ${fillTemplate(template.subject, SAMPLE_FACTS)}`, body: `TEST. The facts below are made up.\n\n${fillTemplate(template.body, SAMPLE_FACTS)}`, path: "/app/settings#miles-emails", button: template.button, unsubscribe: template.id === "attendee_start" });
  if (!result.ok) return { ok: false, message: `The test did not go out: ${result.error}` };
  return { ok: true, message: isResendConfigured() ? "TEST sent to Sequoia." : "TEST recorded, but nothing left: email is not set up on this deployment." };
}
