import { listDonationPublications } from "../api/donations";
import { PublicationSettings } from "./components/DonationsManager/PublicationSettings";
import { PublicationReview } from "./components/DonationsManager/PublicationReview";
import { ProgramRecognitionPanel } from "./components/DonationsManager/ProgramRecognitionPanel";
import type {
  DonationRecord,
  DonationSettings,
  ManualDonationCreateRequest,
} from "@choir/contracts";
import { Tabs, TabsContent, TabsList, TabsTrigger, useConfirmation } from "@choir/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import {
  createManualOrganizationDonation,
  refundOrganizationDonation,
  sendBulkOrganizationDonationThankYouEmails,
  sendOrganizationDonationThankYouEmail,
  updateOrganizationDonationSettings,
  updateOrganizationDonationThankYou,
} from "../api/donations";
import { getOrganizationPaymentSettings } from "../api/platform";
import { queryKeys } from "../api/queryKeys";
import { PatronsTab } from "./components/DonationsManager/PatronsTab";
import { DonationHistoryTab } from "./components/DonationsManager/DonationHistoryTab";
import { DonationLevelDialog } from "./components/DonationsManager/DonationLevelDialog";
import { DonationLevelsTab } from "./components/DonationsManager/DonationLevelsTab";
import { DonationPageSettingsTab } from "./components/DonationsManager/DonationPageSettingsTab";
import { DonationPortalTab } from "./components/DonationsManager/DonationPortalTab";
import {
  useDonationLevels,
  useDonationPortalCopy,
  useDonationQueries,
  useDonorSuggestions,
} from "./components/DonationsManager/hooks";
import { ManualDonationModal } from "./components/DonationsManager/ManualDonationModal";
import type { DonationTab } from "./components/DonationsManager/types";

export function DonationsManager({ enabled }: { readonly enabled: boolean }) {
  const queryClient = useQueryClient();

  const { donationState, patronState, patrons, settings, settingsState, timezone, exportTimezone } =
    useDonationQueries(enabled);

  const [refundId, setRefundId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [tab, setTab] = useState<DonationTab>(() =>
    new URLSearchParams(window.location.search).get("view") === "patrons" ? "patrons" : "history",
  );
  const jumpToPublication = useRef(false);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const { confirm, confirmationDialog } = useConfirmation();

  async function saveSettings(newSettings: DonationSettings): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      const saved = await updateOrganizationDonationSettings(newSettings);
      queryClient.setQueryData(queryKeys.organization.donationSettings, saved);
      setMessage("Donation settings saved.");
    } catch (err: unknown) {
      setMessage("The donation settings could not be saved.");
      throw err;
    } finally {
      setBusy(false);
    }
  }

  const {
    deleteLevel,
    editingLevelId,
    levelAmount,
    levelArtworkInstructions,
    levelBenefit,
    levelEligibleForRecognition,
    levelError,
    levelIncludesProgramAd,
    levelLabel,
    openEditLevel,
    openNewLevel,
    saveLevel,
    setLevelAmount,
    setLevelArtworkInstructions,
    setLevelBenefit,
    setLevelEligibleForRecognition,
    setLevelIncludesProgramAd,
    setLevelLabel,
    setSettingsDialogOpen,
    settingsDialogOpen,
  } = useDonationLevels({
    confirm,
    onSaveSettings: saveSettings,
    setBusy,
    setMessage,
    settings,
  });

  const {
    checkoutDonationDescription,
    checkoutDonationEnabled,
    checkoutDonationError,
    checkoutDonationHeading,
    checkoutDonationPresets,
    portalButtonText,
    portalDescription,
    portalSaveError,
    portalSaving,
    portalThankYouMessage,
    savePortalSettings,
    setCheckoutDonationDescription,
    setCheckoutDonationEnabled,
    setCheckoutDonationHeading,
    setCheckoutDonationPresets,
    setPortalButtonText,
    setPortalDescription,
    setPortalThankYouMessage,
    setTaxAcknowledgmentEnabled,
    setTaxAcknowledgmentLegalName,
    setTaxAcknowledgmentStatement,
    setTaxAcknowledgmentTaxId,
    taxAcknowledgmentEnabled,
    taxAcknowledgmentLegalName,
    taxAcknowledgmentStatement,
    taxAcknowledgmentTaxId,
  } = useDonationPortalCopy({
    busy,
    onSaveSettings: saveSettings,
    settings,
  });

  const publicationQuery = useQuery({
    enabled: enabled && manualModalOpen,
    queryKey: queryKeys.organization.donationPublications(),
    queryFn: () => listDonationPublications(),
  });
  const paymentSettingsQuery = useQuery({
    enabled: enabled && tab === "pageSettings",
    queryFn: ({ signal }) => getOrganizationPaymentSettings(signal),
    queryKey: queryKeys.organization.paymentSettings,
  });
  const donorSuggestions = useDonorSuggestions(manualModalOpen, patrons);
  const [refreshing, setRefreshing] = useState(false);

  async function handleRefreshDonations(): Promise<void> {
    setRefreshing(true);
    try {
      await queryClient.invalidateQueries({ queryKey: queryKeys.organization.donations });
    } catch {
      setMessage("Status could not be refreshed. The last known status is still shown.");
    } finally {
      setRefreshing(false);
    }
  }

  async function refund(donationId: string) {
    setBusy(true);
    setMessage(null);
    try {
      const refunded = await refundOrganizationDonation(donationId);
      queryClient.setQueryData(
        queryKeys.organization.donations,
        (current: readonly DonationRecord[] | undefined) =>
          (current ?? []).map((d) => (d.id === refunded.id ? refunded : d)),
      );
      setRefundId(null);
      if (refunded.status === "refunded") {
        setMessage("Donation refunded.");
      } else if (refunded.refundRequested) {
        setMessage(
          "Refund requested. Refresh the donation status to confirm when Stripe finishes processing it.",
        );
      } else {
        setMessage("The donation refund request was recorded.");
      }
    } catch {
      setMessage("The donation could not be refunded.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveManualDonation(payload: ManualDonationCreateRequest): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      const created = await createManualOrganizationDonation(payload);
      queryClient.setQueryData(
        queryKeys.organization.donations,
        (current: readonly DonationRecord[] | undefined) => [created, ...(current ?? [])],
      );
      await queryClient.invalidateQueries({ queryKey: queryKeys.organization.patrons });
      await queryClient.invalidateQueries({
        queryKey: ["organization", "donations", "recognition"],
      });
      setMessage(
        payload.sendThankYouEmail
          ? "Manual donation recorded and thank-you email queued."
          : "Manual donation recorded.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateThankYou(donationId: string, thankYouSent: boolean): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      const updated = await updateOrganizationDonationThankYou({ donationId, thankYouSent });
      queryClient.setQueryData(
        queryKeys.organization.donations,
        (current: readonly DonationRecord[] | undefined) =>
          (current ?? []).map((d) => (d.id === updated.id ? updated : d)),
      );
      setMessage(thankYouSent ? "Thank-you marked as sent." : "Thank-you marked as pending.");
    } catch {
      setMessage("The thank-you status could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSendThankYouEmail(payload: {
    readonly contentMarkdown?: string | undefined;
    readonly donationId: string;
    readonly personalNote: string;
    readonly subject?: string | undefined;
  }): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      const updated = await sendOrganizationDonationThankYouEmail(payload);
      queryClient.setQueryData(
        queryKeys.organization.donations,
        (current: readonly DonationRecord[] | undefined) =>
          (current ?? []).map((d) => (d.id === updated.id ? updated : d)),
      );
      setMessage(`Thank-you email queued for ${updated.buyerName}.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleSendBulkThankYouEmails(donationIds: readonly string[]): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      const result = await sendBulkOrganizationDonationThankYouEmails({
        donationIds: [...donationIds],
      });
      if (result.donations.length > 0) {
        const updatedById = new Map(result.donations.map((d) => [d.id, d]));
        queryClient.setQueryData(
          queryKeys.organization.donations,
          (current: readonly DonationRecord[] | undefined) =>
            (current ?? []).map((d) => updatedById.get(d.id) ?? d),
        );
      }
      if (result.queuedCount === 0) {
        setMessage("No eligible pending donations were queued.");
      } else {
        const skippedNote =
          result.skipped.length > 0 ? ` (${String(result.skipped.length)} skipped)` : "";
        setMessage(
          `Queued ${String(result.queuedCount)} thank-you ${result.queuedCount === 1 ? "email" : "emails"}${skippedNote}.`,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  if (!enabled) return null;
  return (
    <section className="panel" aria-label="Donations and giving management">
      {message && !settingsDialogOpen && !manualModalOpen ? (
        <p className="notice notice--info" role="status">
          {message}
        </p>
      ) : null}

      <Tabs onValueChange={setTab} value={tab}>
        <TabsList
          aria-label="Donation sections"
          as="nav"
          className="ticketing-tabs donation-manager-tabs"
        >
          <TabsTrigger
            aria-controls="donation-history-panel"
            id="donation-history-tab"
            value="history"
          >
            Donation History
          </TabsTrigger>
          <TabsTrigger
            aria-controls="donation-recognition-panel"
            id="donation-recognition-tab"
            value="recognition"
          >
            Program recognition
          </TabsTrigger>
          <TabsTrigger
            aria-controls="donation-patrons-panel"
            id="donation-patrons-tab"
            value="patrons"
          >
            Patron summaries
          </TabsTrigger>
          <TabsTrigger
            aria-controls="donation-levels-panel"
            id="donation-levels-tab"
            value="levels"
          >
            Donor levels
          </TabsTrigger>
          <TabsTrigger
            aria-controls="donation-portal-panel"
            id="donation-portal-tab"
            value="portal"
          >
            Public portal
          </TabsTrigger>
          <TabsTrigger
            aria-controls="donation-page-settings-panel"
            id="donation-page-settings-tab"
            value="pageSettings"
          >
            Page settings
          </TabsTrigger>
        </TabsList>

        <TabsContent
          aria-labelledby="donation-history-tab"
          id="donation-history-panel"
          value="history"
        >
          <DonationHistoryTab
            afterSummary={<PublicationReview />}
            busy={busy}
            donationState={donationState}
            onOpenManualModal={() => {
              setManualModalOpen(true);
            }}
            onOpenPageSettings={() => {
              setTab("pageSettings");
            }}
            onRefresh={handleRefreshDonations}
            onSendBulkThankYouEmails={handleSendBulkThankYouEmails}
            onSendThankYouEmail={handleSendThankYouEmail}
            refreshing={refreshing}
            refund={refund}
            refundId={refundId}
            setRefundId={setRefundId}
            taxAcknowledgmentEnabled={Boolean(settings?.taxAcknowledgment?.enabled)}
            timezone={timezone}
            exportTimezone={exportTimezone}
            updateThankYou={handleUpdateThankYou}
          />
        </TabsContent>
        <TabsContent
          aria-labelledby="donation-recognition-tab"
          id="donation-recognition-panel"
          value="recognition"
        >
          <ProgramRecognitionPanel timezone={exportTimezone} />
        </TabsContent>
        <TabsContent
          aria-labelledby="donation-patrons-tab"
          id="donation-patrons-panel"
          value="patrons"
        >
          <PatronsTab patronState={patronState} />
        </TabsContent>
        <TabsContent
          aria-labelledby="donation-levels-tab"
          id="donation-levels-panel"
          value="levels"
        >
          <DonationLevelsTab
            busy={busy}
            deleteLevel={deleteLevel}
            editLevel={openEditLevel}
            newLevel={openNewLevel}
            onViewPublication={() => {
              jumpToPublication.current = true;
              setTab("pageSettings");
            }}
            settingsState={settingsState}
          />
        </TabsContent>
        <TabsContent
          aria-labelledby="donation-portal-tab"
          id="donation-portal-panel"
          value="portal"
        >
          <DonationPortalTab settingsState={settingsState} />
        </TabsContent>
        <TabsContent
          aria-labelledby="donation-page-settings-tab"
          id="donation-page-settings-panel"
          value="pageSettings"
        >
          <div
            aria-label="Publication settings"
            className="scroll-mt-24"
            role="region"
            tabIndex={-1}
            ref={(element) => {
              if (element && jumpToPublication.current) {
                jumpToPublication.current = false;
                element.focus({ preventScroll: true });
                element.scrollIntoView({ block: "start" });
              }
            }}
          >
            <PublicationSettings />
          </div>
          <DonationPageSettingsTab
            busy={busy || portalSaving}
            checkoutDonationDescription={checkoutDonationDescription}
            checkoutDonationEnabled={checkoutDonationEnabled}
            checkoutDonationError={checkoutDonationError}
            checkoutDonationHeading={checkoutDonationHeading}
            checkoutDonationPresets={checkoutDonationPresets}
            donationsPaymentActive={paymentSettingsQuery.data?.activations.donations}
            portalButtonText={portalButtonText}
            portalDescription={portalDescription}
            portalSaveError={portalSaveError}
            portalThankYouMessage={portalThankYouMessage}
            savePortalSettings={savePortalSettings}
            setCheckoutDonationDescription={setCheckoutDonationDescription}
            setCheckoutDonationEnabled={setCheckoutDonationEnabled}
            setCheckoutDonationHeading={setCheckoutDonationHeading}
            setCheckoutDonationPresets={setCheckoutDonationPresets}
            setPortalButtonText={setPortalButtonText}
            setPortalDescription={setPortalDescription}
            setPortalThankYouMessage={setPortalThankYouMessage}
            setTaxAcknowledgmentEnabled={setTaxAcknowledgmentEnabled}
            setTaxAcknowledgmentLegalName={setTaxAcknowledgmentLegalName}
            setTaxAcknowledgmentStatement={setTaxAcknowledgmentStatement}
            setTaxAcknowledgmentTaxId={setTaxAcknowledgmentTaxId}
            settingsState={settingsState}
            taxAcknowledgmentEnabled={taxAcknowledgmentEnabled}
            taxAcknowledgmentLegalName={taxAcknowledgmentLegalName}
            taxAcknowledgmentStatement={taxAcknowledgmentStatement}
            taxAcknowledgmentTaxId={taxAcknowledgmentTaxId}
          />
        </TabsContent>
      </Tabs>

      <DonationLevelDialog
        busy={busy}
        editingLevelId={editingLevelId}
        error={levelError}
        levelAmount={levelAmount}
        levelArtworkInstructions={levelArtworkInstructions}
        levelBenefit={levelBenefit}
        levelEligibleForRecognition={levelEligibleForRecognition}
        levelIncludesProgramAd={levelIncludesProgramAd}
        levelLabel={levelLabel}
        onClose={() => {
          setSettingsDialogOpen(false);
        }}
        open={settingsDialogOpen}
        saveLevel={saveLevel}
        setLevelAmount={setLevelAmount}
        setLevelArtworkInstructions={setLevelArtworkInstructions}
        setLevelBenefit={setLevelBenefit}
        setLevelEligibleForRecognition={setLevelEligibleForRecognition}
        setLevelIncludesProgramAd={setLevelIncludesProgramAd}
        setLevelLabel={setLevelLabel}
      />

      <ManualDonationModal
        busy={busy}
        onClose={() => {
          setManualModalOpen(false);
        }}
        onSave={handleSaveManualDonation}
        open={manualModalOpen}
        suggestions={donorSuggestions}
        timezone={timezone}
        publications={publicationQuery.data?.publications ?? []}
        currentPublicationId={publicationQuery.data?.current?.id}
      />

      {confirmationDialog}
    </section>
  );
}
