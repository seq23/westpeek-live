/** What a guest reads when a video room cannot open. A provider fault names our plumbing, so it becomes one plain line. */
export function guestVideoMessage(reply: { error?: string; providerFailure?: boolean }, fallback: string) {
  return reply.providerFailure ? "Video is not available right now. Try again in a moment." : reply.error || fallback;
}
