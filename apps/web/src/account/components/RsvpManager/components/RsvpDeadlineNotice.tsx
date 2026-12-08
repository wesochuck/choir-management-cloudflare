import type { OrganizationEvent } from "@choir/contracts";

export function RsvpDeadlineNotice({ event }: { readonly event: OrganizationEvent | null }) {
  if (event?.type !== "Performance") return null;
  if (event.exemptFromRsvpProcessing) {
    return (
      <p className="rsvp-manager__deadline-notice notice notice--info">
        This Performance is exempt from RSVP processing. Performers can still optionally RSVP until
        it starts, with no deadline, automated follow-ups, RSVP expiration, or attendance-status
        penalty.
      </p>
    );
  }
  if (!event.rsvpDeadlineDate) return null;
  return (
    <p
      className={`rsvp-manager__deadline-notice ${
        event.rsvpDeadlinePassed ? "notice notice--warning" : "notice notice--info"
      }`}
    >
      {event.rsvpDeadlinePassed
        ? `Member self-service RSVP is closed. The deadline was ${event.rsvpDeadlineDate}. Administrators can still override responses.`
        : `Member RSVP deadline: ${event.rsvpDeadlineDate} through 11:59 p.m.`}
    </p>
  );
}
