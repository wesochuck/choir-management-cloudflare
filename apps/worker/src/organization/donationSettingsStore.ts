import { currentDonationPublication } from "./donationPublicationStore";
import type { DurableObjectStorage } from "@cloudflare/workers-types";
import {
  checkoutDonationSettingsSchema,
  donationSettingsSchema,
  donationTaxAcknowledgmentSettingsSchema,
  type CheckoutDonationSettings,
  type DonationSettings,
  type DonationTaxAcknowledgmentSettings,
} from "@choir/contracts";

interface DonationSettingsActor {
  readonly actorUserId: string;
  readonly requestId: string;
}

export const defaultCheckoutDonationSettings: CheckoutDonationSettings =
  checkoutDonationSettingsSchema.parse({});

export const defaultDonationTaxAcknowledgmentSettings: DonationTaxAcknowledgmentSettings =
  donationTaxAcknowledgmentSettingsSchema.parse({});

const defaultDonationSettings: DonationSettings = {
  buttonText: "Support our Music",
  checkoutDonation: defaultCheckoutDonationSettings,
  description:
    "Your contribution helps us keep the music playing and supports our mission in the community.",
  levels: [
    { amountCents: 2_500, benefit: "Mention in program", id: "level-1", label: "Friend" },
    { amountCents: 5_000, benefit: "Mention in program", id: "level-2", label: "Supporter" },
    { amountCents: 10_000, benefit: "Priority seating", id: "level-3", label: "Patron" },
    {
      amountCents: 25_000,
      benefit: "Invitation to VIP reception",
      id: "level-4",
      label: "Benefactor",
    },
  ],
  taxAcknowledgment: defaultDonationTaxAcknowledgmentSettings,
  thankYouMessage:
    "Your support helps us continue our programs and share our music with the community.",
};

export function storedDonationSettings(storage: DurableObjectStorage): DonationSettings {
  try {
    const raw = storage.sql
      .exec<{ readonly settings: string }>(
        "SELECT donation_settings_json AS settings FROM organization_metadata LIMIT 1",
      )
      .toArray()
      .at(0)?.settings;
    if (raw) {
      const parsed = donationSettingsSchema.safeParse(JSON.parse(raw));
      if (parsed.success)
        return {
          ...parsed.data,
          checkoutDonation: parsed.data.checkoutDonation ?? defaultCheckoutDonationSettings,
          levels: [...parsed.data.levels].sort((a, b) => a.amountCents - b.amountCents),
          publication: currentDonationPublication(storage),
          taxAcknowledgment:
            parsed.data.taxAcknowledgment ?? defaultDonationTaxAcknowledgmentSettings,
        };
    }
  } catch {
    // Keep existing Organizations usable if the setting predates this feature.
  }
  return { ...defaultDonationSettings, publication: currentDonationPublication(storage) };
}

export function readDonationSettingsFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  const identity = storage.sql
    .exec<{ readonly organizationId: string }>(
      "SELECT organization_id AS organizationId FROM organization_metadata LIMIT 1",
    )
    .toArray()
    .at(0);
  if (!organizationId || identity?.organizationId !== organizationId) {
    return Response.json({ code: "organization_identity_conflict" }, { status: 409 });
  }
  return Response.json(storedDonationSettings(storage));
}

export function updateDonationSettingsInStore(
  storage: DurableObjectStorage,
  organizationId: string,
  settings: DonationSettings,
  actor: DonationSettingsActor,
): Response {
  const identity = storage.sql
    .exec<{ readonly organizationId: string }>(
      "SELECT organization_id AS organizationId FROM organization_metadata LIMIT 1",
    )
    .toArray()
    .at(0);
  if (identity?.organizationId !== organizationId) {
    return Response.json({ code: "organization_identity_conflict" }, { status: 409 });
  }
  const now = new Date().toISOString();
  const sortedSettings: DonationSettings = {
    ...settings,
    checkoutDonation: settings.checkoutDonation ?? defaultCheckoutDonationSettings,
    levels: [...settings.levels].sort((a, b) => a.amountCents - b.amountCents),
    taxAcknowledgment: settings.taxAcknowledgment ?? defaultDonationTaxAcknowledgmentSettings,
  };
  storage.transactionSync(() => {
    storage.sql.exec(
      "UPDATE organization_metadata SET donation_settings_json = ?, updated_at = ?",
      JSON.stringify(sortedSettings),
      now,
    );
    storage.sql.exec(
      `INSERT INTO audit_events
        (id, actor_type, actor_id, action, target_type, target_id,
         request_id, change_summary, occurred_at)
       VALUES (?, 'organization_member', ?, 'donation.settings_updated',
         'organization', ?, ?, ?, ?)`,
      crypto.randomUUID(),
      actor.actorUserId,
      organizationId,
      actor.requestId,
      JSON.stringify({
        checkoutDonationEnabled: sortedSettings.checkoutDonation?.enabled ?? false,
        levelCount: sortedSettings.levels.length,
        taxAcknowledgmentEnabled: sortedSettings.taxAcknowledgment?.enabled ?? false,
      }),
      now,
    );
  });
  return Response.json(sortedSettings);
}
