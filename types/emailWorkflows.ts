export type EmailWorkflowType =
  | "client_invite"
  | "speaker_invite"
  | "sponsor_setup_invite"
  | "contractor_assignment"
  | "approval_request"
  | "changes_requested"
  | "tech_check_reminder"
  | "asset_deadline_reminder"
  | "show_day_reminder"
  | "testing_failure_alert"
  | "report_ready"
  // The crew call sheet (16 Sep 2026). It was the one segment the old Communications panel had and
  // the new one did not, so it came across when that panel was deleted rather than being lost.
  | "crew_call_sheet"
  // The plan-an-event path (migration 0036): the approval the client is sent, and the five
  // instruction emails that go out when the event is paid for. Each instruction carries a link to
  // an editable /how-it-works page, never a copy of it.
  | "scope_approved"
  | "instructions_client"
  | "instructions_crew"
  | "instructions_speaker"
  | "instructions_sponsor"
  | "instructions_attendee"
  // Miles hands an ask to Scooter or Sequoia (migration 0011). Internal only: it never goes to a guest.
  | "miles_handoff"
  // Miles's AI spend reached 80% or 100% of a cap (migration 0012). Internal only.
  | "miles_cap"
  // Miles's reminder ladder and morning report (migration 0013): approved wording only, event switch on.
  | "miles_reminder"
  | "miles_report";

export interface EmailWorkflowPayload {
  agencyId?: string;
  clientId?: string;
  eventId?: string;
  workflowType: EmailWorkflowType;
  to: string;
  subject: string;
  eventName?: string;
  recipientName?: string;
  actionUrl?: string;
  /** The words on the button; "Open task" when absent. */
  actionLabel?: string;
  dueAt?: string;
  summary?: string;
}
