import { useOrganizationTimezone } from "../../useOrganizationTimezone";
import type { DonationLevel, DonationSettings, PatronRecord } from "@choir/contracts";
import { buildDonorSuggestions, type DonorSuggestion } from "@choir/domain";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type SyntheticEvent } from "react";

import {
  getOrganizationDonationSettings,
  listOrganizationDonations,
  listOrganizationPatrons,
} from "../../../api/donations";
import { listOrganizationDirectory } from "../../../api/profiles";
import { queryKeys } from "../../../api/queryKeys";
import { listOrganizationTicketOrders } from "../../../api/ticketing";
import { usePersistedDraft } from "../../../persistence";
import type { DonationSettingsState, DonationState, PatronState } from "./types";

const DEFAULT_DONATION_THANK_YOU_MESSAGE =
  "Your support helps us continue our programs and share our music with the community.";

export function useDonationQueries(enabled: boolean) {
  const {
    data: donations = [],
    isLoading: donationsLoading,
    isError: donationsError,
  } = useQuery({
    enabled,
    queryFn: ({ signal }) => listOrganizationDonations(signal),
    queryKey: queryKeys.organization.donations,
  });

  const {
    data: patrons = [],
    isLoading: patronsLoading,
    isError: patronsError,
  } = useQuery({
    enabled,
    queryFn: ({ signal }) => listOrganizationPatrons(signal),
    queryKey: queryKeys.organization.patrons,
  });

  const {
    data: settings,
    isLoading: settingsLoading,
    isError: settingsError,
  } = useQuery({
    enabled,
    queryFn: ({ signal }) => getOrganizationDonationSettings(signal),
    queryKey: queryKeys.organization.donationSettings,
  });

  const { timezone: exportTimezone } = useOrganizationTimezone(enabled);
  const timezone = exportTimezone ?? "UTC";

  const donationState: DonationState = useMemo(
    () =>
      donationsError
        ? { status: "error" }
        : donationsLoading
          ? { status: "loading" }
          : { donations, status: "ready" },
    [donations, donationsError, donationsLoading],
  );

  const patronState: PatronState = useMemo(
    () =>
      patronsError
        ? { status: "error" }
        : patronsLoading
          ? { status: "loading" }
          : { patrons, status: "ready" },
    [patrons, patronsError, patronsLoading],
  );

  const settingsState: DonationSettingsState = useMemo(
    () =>
      settingsError
        ? { status: "error" }
        : settingsLoading || !settings
          ? { status: "loading" }
          : { settings, status: "ready" },
    [settings, settingsError, settingsLoading],
  );

  return {
    donationState,
    patronState,
    patrons,
    settings,
    settingsState,
    timezone,
    exportTimezone,
  };
}

export function useDonorSuggestions(
  manualModalOpen: boolean,
  patrons: readonly PatronRecord[],
): readonly DonorSuggestion[] {
  const [suggestions, setSuggestions] = useState<readonly DonorSuggestion[]>([]);

  useEffect(() => {
    if (!manualModalOpen) return;
    let cancelled = false;
    async function gather(): Promise<void> {
      const [ordersResult, directoryResult] = await Promise.allSettled([
        listOrganizationTicketOrders(),
        listOrganizationDirectory(),
      ]);
      if (cancelled) return;
      const patronList = patrons.map((patron) => ({
        email: patron.email,
        name: patron.name,
        totalDonatedCents: patron.totalDonatedCents,
      }));
      const buyers =
        ordersResult.status === "fulfilled"
          ? ordersResult.value.map((order) => ({
              buyerEmail: order.buyerEmail,
              buyerName: order.buyerName,
            }))
          : [];
      const members =
        directoryResult.status === "fulfilled"
          ? directoryResult.value.map((profile) => ({
              displayName: profile.displayName,
              email: profile.email,
            }))
          : [];
      setSuggestions(buildDonorSuggestions(patronList, buyers, members));
    }
    void gather();
    return () => {
      cancelled = true;
    };
  }, [manualModalOpen, patrons]);

  return suggestions;
}

export function useDonationLevels({
  confirm,
  onSaveSettings,
  setBusy,
  setMessage,
  settings,
}: {
  readonly confirm: (options: {
    readonly confirmLabel: string;
    readonly description: string;
    readonly destructive?: boolean;
    readonly title: string;
  }) => Promise<boolean>;
  readonly onSaveSettings: (settings: DonationSettings) => Promise<void>;
  readonly setBusy: (busy: boolean) => void;
  readonly setMessage: (msg: string | null) => void;
  readonly settings: DonationSettings | undefined;
}) {
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [editingLevelId, setEditingLevelId] = useState<string | null>(null);
  const [levelError, setLevelError] = useState<string | null>(null);
  const [levelLabel, setLevelLabel] = useState("");
  const [levelAmount, setLevelAmount] = useState("");
  const [levelBenefit, setLevelBenefit] = useState("");
  const [levelEligibleForRecognition, setLevelEligibleForRecognition] = useState(true);
  const [levelIncludesProgramAd, setLevelIncludesProgramAd] = useState(false);
  const [levelArtworkInstructions, setLevelArtworkInstructions] = useState("");

  function openNewLevel(): void {
    setEditingLevelId(null);
    setLevelLabel("");
    setLevelAmount("");
    setLevelBenefit("");
    setLevelEligibleForRecognition(true);
    setLevelIncludesProgramAd(false);
    setLevelArtworkInstructions("");
    setLevelError(null);
    setSettingsDialogOpen(true);
  }

  function openEditLevel(level: DonationLevel | DonationSettings["levels"][number]): void {
    setEditingLevelId(level.id);
    setLevelLabel(level.label);
    setLevelAmount((level.amountCents / 100).toFixed(2));
    setLevelBenefit(level.benefit);
    setLevelEligibleForRecognition(level.eligibleForProgramRecognition !== false);
    setLevelIncludesProgramAd(Boolean(level.includesProgramAd));
    setLevelArtworkInstructions(level.artworkInstructions ?? "");
    setLevelError(null);
    setSettingsDialogOpen(true);
  }

  async function saveLevel(formEvent: SyntheticEvent<HTMLFormElement>): Promise<void> {
    formEvent.preventDefault();
    if (!settings) return;
    setLevelError(null);
    const amountCents = Math.round(Number(levelAmount) * 100);
    if (!levelLabel.trim() || !Number.isFinite(amountCents) || amountCents <= 0) {
      setLevelError("Provide a level label and a valid positive amount.");
      return;
    }
    const level: DonationLevel = {
      amountCents,
      artworkInstructions: levelIncludesProgramAd ? levelArtworkInstructions.trim() : "",
      benefit: levelBenefit.trim(),
      eligibleForProgramRecognition: levelEligibleForRecognition,
      id: editingLevelId ?? `level-${crypto.randomUUID()}`,
      includesProgramAd: levelIncludesProgramAd,
      label: levelLabel.trim(),
    };
    const nextLevels = editingLevelId
      ? settings.levels.map((candidate) => (candidate.id === editingLevelId ? level : candidate))
      : [...settings.levels, level];
    const levels = [...nextLevels].sort((a, b) => a.amountCents - b.amountCents);
    setBusy(true);
    setMessage(null);
    try {
      await onSaveSettings({ ...settings, levels });
      setLevelError(null);
      setSettingsDialogOpen(false);
      setMessage("Donation level saved.");
    } catch (saveError: unknown) {
      setLevelError(
        saveError instanceof Error ? saveError.message : "The donation level could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function deleteLevel(levelId: string): Promise<void> {
    if (!settings) return;
    const ok = await confirm({
      confirmLabel: "Delete level",
      description: "This donor level will be permanently removed from the public donation page.",
      destructive: true,
      title: "Delete donation level?",
    });
    if (!ok) return;
    try {
      await onSaveSettings({
        ...settings,
        levels: settings.levels.filter((level) => level.id !== levelId),
      });
    } catch {
      // onSaveSettings already surfaces the error message.
    }
  }

  return {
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
  };
}

const DEFAULT_CHECKOUT_DONATION = {
  description: "Add an optional tax-deductible donation to your ticket order.",
  enabled: false,
  heading: "Support our music",
  suggestedAmountsCents: [500, 1_000, 2_500, 5_000] as readonly number[],
};

const DEFAULT_TAX_ACKNOWLEDGMENT = {
  enabled: false,
  legalName: "",
  statement:
    "No goods or services were provided in exchange for this contribution. Please retain this acknowledgment for your tax records.",
  taxId: "",
};

function formatPresetDollars(amountsCents: readonly number[]): string {
  return amountsCents
    .map((cents) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2)))
    .join(", ");
}

function parsePresetDollars(raw: string): number[] | null {
  const parts = raw
    .split(",")
    .map((part) => part.trim().replace(/^\$/, ""))
    .filter((part) => part.length > 0);
  if (parts.length === 0 || parts.length > 6) return null;
  const result: number[] = [];
  for (const part of parts) {
    const value = Number(part);
    if (!Number.isFinite(value)) return null;
    const cents = Math.round(value * 100);
    if (cents < 100 || cents > 10_000_000) return null;
    if (!result.includes(cents)) result.push(cents);
  }
  return result.length > 0 ? result : null;
}

interface DonationPortalCopyDraft {
  buttonText: string;
  checkoutDonationDescription: string;
  checkoutDonationEnabled: boolean;
  checkoutDonationHeading: string;
  checkoutDonationPresets: string;
  description: string;
  taxAcknowledgmentEnabled: boolean;
  taxAcknowledgmentLegalName: string;
  taxAcknowledgmentStatement: string;
  taxAcknowledgmentTaxId: string;
  thankYouMessage: string;
}

function buildPortalCopyDraft(settings: DonationSettings): DonationPortalCopyDraft {
  const cd = settings.checkoutDonation ?? DEFAULT_CHECKOUT_DONATION;
  const tax = settings.taxAcknowledgment ?? DEFAULT_TAX_ACKNOWLEDGMENT;
  return {
    buttonText: settings.buttonText,
    checkoutDonationDescription: cd.description ?? DEFAULT_CHECKOUT_DONATION.description,
    checkoutDonationEnabled: cd.enabled ?? false,
    checkoutDonationHeading: cd.heading ?? DEFAULT_CHECKOUT_DONATION.heading,
    checkoutDonationPresets: formatPresetDollars(
      cd.suggestedAmountsCents ?? DEFAULT_CHECKOUT_DONATION.suggestedAmountsCents,
    ),
    description: settings.description,
    taxAcknowledgmentEnabled: tax.enabled ?? false,
    taxAcknowledgmentLegalName: tax.legalName ?? "",
    taxAcknowledgmentStatement: tax.statement ?? DEFAULT_TAX_ACKNOWLEDGMENT.statement,
    taxAcknowledgmentTaxId: tax.taxId ?? "",
    thankYouMessage: settings.thankYouMessage ?? DEFAULT_DONATION_THANK_YOU_MESSAGE,
  };
}

function normalizePortalCopyDraft(val: DonationPortalCopyDraft): DonationPortalCopyDraft {
  return {
    buttonText: val.buttonText.trim(),
    checkoutDonationDescription: val.checkoutDonationDescription.trim(),
    checkoutDonationEnabled: val.checkoutDonationEnabled,
    checkoutDonationHeading: val.checkoutDonationHeading.trim(),
    checkoutDonationPresets: val.checkoutDonationPresets.trim(),
    description: val.description.trim(),
    taxAcknowledgmentEnabled: val.taxAcknowledgmentEnabled,
    taxAcknowledgmentLegalName: val.taxAcknowledgmentLegalName.trim(),
    taxAcknowledgmentStatement: val.taxAcknowledgmentStatement.trim(),
    taxAcknowledgmentTaxId: val.taxAcknowledgmentTaxId.trim(),
    thankYouMessage: val.thankYouMessage.trim(),
  };
}

const EMPTY_PORTAL_COPY_DRAFT: DonationPortalCopyDraft = {
  buttonText: "",
  checkoutDonationDescription: DEFAULT_CHECKOUT_DONATION.description,
  checkoutDonationEnabled: false,
  checkoutDonationHeading: DEFAULT_CHECKOUT_DONATION.heading,
  checkoutDonationPresets: formatPresetDollars(DEFAULT_CHECKOUT_DONATION.suggestedAmountsCents),
  description: "",
  taxAcknowledgmentEnabled: false,
  taxAcknowledgmentLegalName: "",
  taxAcknowledgmentStatement: DEFAULT_TAX_ACKNOWLEDGMENT.statement,
  taxAcknowledgmentTaxId: "",
  thankYouMessage: DEFAULT_DONATION_THANK_YOU_MESSAGE,
};

export function useDonationPortalCopy({
  onSaveSettings,
  settings,
}: {
  readonly busy: boolean;
  readonly onSaveSettings: (settings: DonationSettings) => Promise<void>;
  readonly settings: DonationSettings | undefined;
}) {
  const [checkoutDonationError, setCheckoutDonationError] = useState<string | null>(null);
  const initialValue = useMemo<DonationPortalCopyDraft | null>(
    () => (settings ? buildPortalCopyDraft(settings) : null),
    [settings],
  );

  const {
    draft,
    error: portalSaveError,
    save: saveDraft,
    saving: portalSaving,
    updateField,
  } = usePersistedDraft<DonationPortalCopyDraft>({
    initialValue,
    normalize: normalizePortalCopyDraft,
    resourceKey: "organization-donation-portal-copy",
    save: async (currentDraft) => {
      if (!settings || !currentDraft.buttonText.trim()) {
        throw new Error("Button text is required.");
      }
      const parsedPresets = parsePresetDollars(currentDraft.checkoutDonationPresets);
      if (!parsedPresets) {
        setCheckoutDonationError(
          "Enter 1 to 6 comma-separated dollar amounts of at least $1.00 (for example: 5, 10, 25, 50).",
        );
        throw new Error("Invalid suggested donation amounts.");
      }
      const heading =
        currentDraft.checkoutDonationHeading.trim() || DEFAULT_CHECKOUT_DONATION.heading;
      setCheckoutDonationError(null);
      const updated: DonationSettings = {
        ...settings,
        buttonText: currentDraft.buttonText.trim(),
        checkoutDonation: {
          description: currentDraft.checkoutDonationDescription.trim(),
          enabled: currentDraft.checkoutDonationEnabled,
          heading,
          suggestedAmountsCents: parsedPresets,
        },
        description: currentDraft.description.trim(),
        taxAcknowledgment: {
          enabled: currentDraft.taxAcknowledgmentEnabled,
          legalName: currentDraft.taxAcknowledgmentLegalName.trim(),
          statement:
            currentDraft.taxAcknowledgmentStatement.trim() || DEFAULT_TAX_ACKNOWLEDGMENT.statement,
          taxId: currentDraft.taxAcknowledgmentTaxId.trim(),
        },
        thankYouMessage: currentDraft.thankYouMessage.trim(),
      };
      await onSaveSettings(updated);
      return buildPortalCopyDraft(updated);
    },
  });

  const resolved = draft ?? initialValue ?? EMPTY_PORTAL_COPY_DRAFT;

  async function savePortalSettings(formEvent: SyntheticEvent<HTMLFormElement>): Promise<void> {
    formEvent.preventDefault();
    await saveDraft();
  }

  return {
    checkoutDonationDescription: resolved.checkoutDonationDescription,
    checkoutDonationEnabled: resolved.checkoutDonationEnabled,
    checkoutDonationError,
    checkoutDonationHeading: resolved.checkoutDonationHeading,
    checkoutDonationPresets: resolved.checkoutDonationPresets,
    portalButtonText: resolved.buttonText,
    portalDescription: resolved.description,
    portalSaveError,
    portalSaving,
    portalThankYouMessage: resolved.thankYouMessage,
    savePortalSettings,
    setCheckoutDonationDescription: (value: string) => {
      updateField("checkoutDonationDescription", value);
    },
    setCheckoutDonationEnabled: (value: boolean) => {
      updateField("checkoutDonationEnabled", value);
    },
    setCheckoutDonationHeading: (value: string) => {
      updateField("checkoutDonationHeading", value);
    },
    setCheckoutDonationPresets: (value: string) => {
      setCheckoutDonationError(null);
      updateField("checkoutDonationPresets", value);
    },
    setPortalButtonText: (text: string) => {
      updateField("buttonText", text);
    },
    setPortalDescription: (desc: string) => {
      updateField("description", desc);
    },
    setPortalThankYouMessage: (message: string) => {
      updateField("thankYouMessage", message);
    },
    setTaxAcknowledgmentEnabled: (value: boolean) => {
      updateField("taxAcknowledgmentEnabled", value);
    },
    setTaxAcknowledgmentLegalName: (value: string) => {
      updateField("taxAcknowledgmentLegalName", value);
    },
    setTaxAcknowledgmentStatement: (value: string) => {
      updateField("taxAcknowledgmentStatement", value);
    },
    setTaxAcknowledgmentTaxId: (value: string) => {
      updateField("taxAcknowledgmentTaxId", value);
    },
    taxAcknowledgmentEnabled: resolved.taxAcknowledgmentEnabled,
    taxAcknowledgmentLegalName: resolved.taxAcknowledgmentLegalName,
    taxAcknowledgmentStatement: resolved.taxAcknowledgmentStatement,
    taxAcknowledgmentTaxId: resolved.taxAcknowledgmentTaxId,
  };
}
