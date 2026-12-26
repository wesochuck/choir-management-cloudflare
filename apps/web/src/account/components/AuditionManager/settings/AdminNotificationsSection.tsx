import type { AuditionMigrationReview, OrganizationAuditionSettings } from "@choir/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { dismissAuditionMigrationReview } from "../../../../api/auditions";
import { AuthApiError } from "../../../../api/client";
import { queryKeys } from "../../../../api/queryKeys";

export function AdminNotificationsSection({
  migrationReviews = [],
}: {
  readonly migrationReviews?: readonly AuditionMigrationReview[];
}) {
  const queryClient = useQueryClient();
  const heading = useRef<HTMLLegendElement>(null);
  const activeButton = useRef<HTMLButtonElement>(null);
  const dismiss = useMutation({
    mutationFn: dismissAuditionMigrationReview,
    onSuccess: async (_result, reviewId) => {
      const queryKey = queryKeys.organization.auditionSettings;
      await queryClient.cancelQueries({ queryKey, exact: true });
      if (document.activeElement === activeButton.current) heading.current?.focus();
      queryClient.setQueryData<OrganizationAuditionSettings>(
        queryKey,
        (current) =>
          current && {
            ...current,
            migrationReviews: current.migrationReviews.filter(({ id }) => id !== reviewId),
          },
      );
    },
  });

  return (
    <fieldset className="surface-card organization-settings-panel form-stack">
      <legend className="sr-only">Audition notifications</legend>
      <header className="panel-card-header">
        <div>
          <h3 ref={heading} tabIndex={-1}>
            Audition notifications
          </h3>
          <p>
            To receive new inquiry alerts, an active profile needs a contact email and “Audition
            notices” enabled under{" "}
            <a className="text-link underline" href="/admin/roster">
              Roster
            </a>{" "}
            → Email &amp; notifications.
          </p>
        </div>
      </header>
      {migrationReviews.length > 0 ? (
        <div className="notice notice--warning form-stack">
          <p>
            <strong>Review migrated notification recipients</strong>
          </p>
          <p>
            Check the address in <a href="/admin/contacts">Contacts</a> and link it to the correct
            roster profile. This warning clears when that profile can receive notices at the listed
            address. If you no longer use the address, or set up notices at a different address,
            dismiss its warning here.
          </p>
          <ul className="account-list">
            {migrationReviews.map((review) => (
              <li className="flex flex-wrap items-center justify-between gap-2" key={review.email}>
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <div>{review.email}</div>
                  <small>
                    {review.reason === "ambiguous"
                      ? "Multiple matches at migration"
                      : "No match at migration"}
                  </small>
                </div>
                {review.id ? (
                  <button
                    className="button button--secondary button--small"
                    type="button"
                    aria-label={`Dismiss warning for ${review.email}`}
                    aria-disabled={dismiss.isPending || undefined}
                    onClick={(event) => {
                      if (dismiss.isPending || !review.id) return;
                      activeButton.current = event.currentTarget;
                      dismiss.mutate(review.id);
                    }}
                  >
                    {dismiss.isPending && dismiss.variables === review.id
                      ? "Dismissing…"
                      : "Dismiss warning"}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {dismiss.isError ? (
        <p className="notice notice--error" role="alert">
          {dismiss.error instanceof AuthApiError
            ? dismiss.error.message
            : "The warning could not be dismissed. Try again."}
        </p>
      ) : null}
      {dismiss.isSuccess ? (
        <p className="field-help" role="status">
          Migration warning dismissed.
        </p>
      ) : null}
    </fieldset>
  );
}
