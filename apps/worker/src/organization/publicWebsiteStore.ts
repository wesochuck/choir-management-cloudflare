import { websiteContentImageIds } from "@choir/domain";
import {
  publicWebsiteProjectionPayloadSchema,
  publicWebsiteSettingsRequestSchema,
  publicWebsiteSettingsSchema,
  normalizedPublicWebsitePages,
  type PublicWebsitePage,
  type PublicWebsiteSettingsRequest,
} from "@choir/contracts";
import { z } from "zod";

import { rosterConfigurationFromStore } from "./calendarManagementStore/shared";
import { storedDonationSettings } from "./donationSettingsStore";
import { parseActivations } from "./paymentSettingsStore";
import { isOwnedWebsiteUpload } from "./websiteFileEligibility";

const actorSchema = z.object({
  actorUserId: z.string().min(1).max(128),
  organizationId: z.string().min(1).max(128),
  requestId: z.uuid(),
});

export const publicWebsiteOperationSchema = z.discriminatedUnion("action", [
  actorSchema.extend({
    action: z.literal("update"),
    settings: publicWebsiteSettingsRequestSchema,
    websiteEditorOnly: z.boolean().optional(),
  }),
  actorSchema.extend({
    action: z.literal("begin_publication"),
    scheduleSettings: publicWebsiteSettingsRequestSchema.optional(),
    expectedVersion: z.number().int().nonnegative().optional(),
  }),
  actorSchema.extend({
    action: z.literal("complete_publication"),
    publishedAt: z.iso.datetime(),
    version: z.number().int().positive(),
  }),
]);

interface IdentityRow {
  readonly [column: string]: SqlStorageValue;
  readonly logoFileId: string | null;
  readonly name: string;
  readonly organizationId: string;
  readonly timezone: string;
}

interface SettingsRow {
  readonly [column: string]: SqlStorageValue;
  readonly aboutUsText: string;
  readonly bodyFont: string;
  readonly contactEmail: string;
  readonly googleAdsConversionLabel: string;
  readonly googleAdsTagId: string;
  readonly footerText: string;
  readonly footerEmbedsJson: string;
  readonly pageLabelsJson: string;
  readonly enabledNavigationJson: string;
  readonly headerFont: string;
  readonly heroFileId: string | null;
  readonly homepageJson: string | null;
  readonly heroHeadline: string;
  readonly heroPositionX: number;
  readonly heroPositionY: number;
  readonly heroPositionZoom: number | null;
  readonly heroSubtitle: string;
  readonly historyText: string;
  readonly pagesJson: string | null;
  readonly homeSectionsJson: string | null;
  readonly themeJson: string | null;
  readonly extraLinksJson: string | null;
  readonly draftRevision: number;
  readonly logoFileId: string | null;
  readonly pendingPublicationVersion: number | null;
  readonly publicationVersion: number;
  readonly publishedAt: string | null;
  readonly showBrandingHeaderFooter: number;
  readonly updatedAt: string;
}

interface PublicEventRow {
  readonly [column: string]: SqlStorageValue;
  readonly advancePriceCents: number;
  readonly dayOfPriceCents: number;
  readonly doorsOpenTime: string;
  readonly graphicFileId: string | null;
  readonly id: string;
  readonly isTicketingEnabled: number;
  readonly location: string;
  readonly publicDetails: string;
  readonly startsAt: string;
  readonly ticketSalesOpenAt: string | null;
  readonly ticketCapacity: number | null;
  readonly title: string;
  readonly venueAddress: string;
  readonly venueName: string;
}

interface MediaRow {
  readonly [column: string]: SqlStorageValue;
  readonly contentType: string;
  readonly id: string;
  readonly sizeBytes: number;
}

interface PublicTicketBundleRow {
  readonly [column: string]: SqlStorageValue;
  readonly capacity: number | null;
  readonly graphicFileId?: string | null;
  readonly id: string;
  readonly priceCents: number;
  readonly saleEndAt: string;
  readonly title: string;
}

function identity(storage: DurableObjectStorage): IdentityRow | undefined {
  return storage.sql
    .exec<IdentityRow>(
      `SELECT organization_id AS organizationId, name, timezone, logo_file_id AS logoFileId
       FROM organization_metadata LIMIT 1`,
    )
    .toArray()
    .at(0);
}

function settingsRow(storage: DurableObjectStorage): SettingsRow {
  return storage.sql
    .exec<SettingsRow>(
      `SELECT homepage_json AS homepageJson, hero_headline AS heroHeadline, hero_subtitle AS heroSubtitle,
        hero_position_x AS heroPositionX, hero_position_y AS heroPositionY,
        hero_position_zoom AS heroPositionZoom,
        about_us_text AS aboutUsText, history_text AS historyText,
        pages_json AS pagesJson, home_sections_json AS homeSectionsJson,
        theme_json AS themeJson, extra_links_json AS extraLinksJson,
        draft_revision AS draftRevision,
        contact_email AS contactEmail, google_ads_conversion_label AS googleAdsConversionLabel, google_ads_tag_id AS googleAdsTagId, footer_text AS footerText, footer_embeds_json AS footerEmbedsJson, page_labels_json AS pageLabelsJson,
        show_branding_header_footer AS showBrandingHeaderFooter,
        header_font AS headerFont, body_font AS bodyFont,
        hero_file_id AS heroFileId, logo_file_id AS logoFileId,
        enabled_navigation_json AS enabledNavigationJson,
        publication_version AS publicationVersion,
        pending_publication_version AS pendingPublicationVersion,
        published_at AS publishedAt, updated_at AS updatedAt
       FROM public_website_settings WHERE singleton = 1`,
    )
    .one();
}

function parsedSettings(row: SettingsRow, organizationName: string) {
  const enabledNavigation: unknown = (() => {
    try {
      return JSON.parse(row.enabledNavigationJson) as unknown;
    } catch {
      return [];
    }
  })();
  const extraLinks: {
    readonly externalNavigationLinks?: unknown;
    readonly navigationOrder?: unknown;
    readonly externalWebsiteUrl?: unknown;
    readonly socialLinks?: unknown;
    readonly performancesTopSections?: unknown;
    readonly performancesBottomSections?: unknown;
    readonly performancesSectionsOnlyWhenNoUpcoming?: unknown;
  } = (() => {
    if (row.extraLinksJson === null) return {};
    try {
      const parsed: unknown = JSON.parse(row.extraLinksJson);
      return typeof parsed === "object" && parsed !== null ? parsed : {};
    } catch {
      return {};
    }
  })();
  return publicWebsiteSettingsSchema.parse({
    pageLabels: JSON.parse(row.pageLabelsJson) as unknown,
    googleAdsConversionLabel: row.googleAdsConversionLabel,
    googleAdsTagId: row.googleAdsTagId,
    footerText: row.footerText,
    footerEmbeds: JSON.parse(row.footerEmbedsJson) as unknown,
    aboutUsText: row.aboutUsText,
    bodyFont: row.bodyFont,
    contactEmail: row.contactEmail,
    enabledNavigation,
    headerFont: row.headerFont,
    heroFileId: row.heroFileId,
    ...(row.homepageJson ? { homepage: JSON.parse(row.homepageJson) as unknown } : {}),
    heroHeadline: row.heroHeadline,
    heroPosition: {
      x: row.heroPositionX,
      y: row.heroPositionY,
      ...(row.heroPositionZoom !== null ? { zoom: row.heroPositionZoom } : {}),
    },
    heroSubtitle: row.heroSubtitle,
    historyText: row.historyText,
    ...(row.pagesJson === null ? {} : { pages: JSON.parse(row.pagesJson) as unknown }),
    ...(row.homeSectionsJson === null
      ? {}
      : { homeSections: JSON.parse(row.homeSectionsJson) as unknown }),
    ...(row.themeJson === null ? {} : { theme: JSON.parse(row.themeJson) as unknown }),
    ...(extraLinks.externalNavigationLinks !== undefined
      ? { externalNavigationLinks: extraLinks.externalNavigationLinks }
      : {}),
    ...(extraLinks.navigationOrder !== undefined
      ? { navigationOrder: extraLinks.navigationOrder }
      : {}),
    ...(extraLinks.externalWebsiteUrl !== undefined
      ? { externalWebsiteUrl: extraLinks.externalWebsiteUrl }
      : {}),
    ...(extraLinks.socialLinks !== undefined ? { socialLinks: extraLinks.socialLinks } : {}),
    ...(extraLinks.performancesTopSections !== undefined
      ? { performancesTopSections: extraLinks.performancesTopSections }
      : {}),
    ...(extraLinks.performancesBottomSections !== undefined
      ? { performancesBottomSections: extraLinks.performancesBottomSections }
      : {}),
    ...(extraLinks.performancesSectionsOnlyWhenNoUpcoming !== undefined
      ? {
          performancesSectionsOnlyWhenNoUpcoming: extraLinks.performancesSectionsOnlyWhenNoUpcoming,
        }
      : {}),
    draftRevision: row.draftRevision,
    logoFileId: row.logoFileId,
    organizationName,
    publicationVersion: row.publicationVersion,
    publishedAt: row.publishedAt,
    showBrandingHeaderFooter: row.showBrandingHeaderFooter === 1,
    updatedAt: row.updatedAt,
  });
}

export function websiteContentImageIsReferenced(
  storage: DurableObjectStorage,
  fileId: string,
): boolean {
  return websiteContentImageIds(parsedSettings(settingsRow(storage), "Organization")).includes(
    fileId,
  );
}

export function canWebsiteEditorReadFileFromStore(
  storage: DurableObjectStorage,
  input: { readonly actorUserId: string; readonly fileId: string; readonly organizationId: string },
): boolean {
  if (identity(storage)?.organizationId !== input.organizationId) return false;
  const row = settingsRow(storage);
  return (
    row.heroFileId === input.fileId ||
    row.logoFileId === input.fileId ||
    websiteContentImageIsReferenced(storage, input.fileId) ||
    isOwnedWebsiteUpload(storage, input.fileId, input.actorUserId)
  );
}

function mediaFile(storage: DurableObjectStorage, fileId: string): MediaRow | undefined {
  return storage.sql
    .exec<MediaRow>(
      `SELECT id, content_type AS contentType, size_bytes AS sizeBytes
       FROM private_files WHERE id = ? AND status = 'ready' LIMIT 1`,
      fileId,
    )
    .toArray()
    .at(0);
}

function validPublicImage(file: MediaRow | undefined): file is MediaRow {
  return (
    file !== undefined &&
    ["image/jpeg", "image/png", "image/webp"].includes(file.contentType) &&
    file.sizeBytes <= 5 * 1024 * 1024
  );
}

export function readPublicWebsiteSettingsFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  const organization = identity(storage);
  if (organization?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  return Response.json(parsedSettings(settingsRow(storage), organization.name));
}

export function readPublicWebsitePerformancesFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
): Response {
  const organization = identity(storage);
  if (organization?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const performances = storage.sql
    .exec<PublicEventRow>(
      `SELECT e.id, e.title,
        (SELECT slug FROM ticket_url_names WHERE kind = 'performance' AND resource_id = e.id) AS ticketSlug,
        e.starts_at AS startsAt, e.location,
        e.advance_price_cents AS advancePriceCents,
        e.day_of_price_cents AS dayOfPriceCents, e.doors_open_time AS doorsOpenTime,
        e.is_ticketing_enabled AS isTicketingEnabled, e.ticket_sales_open_at AS ticketSalesOpenAt, e.ticket_capacity AS ticketCapacity,
        e.public_details AS publicDetails, e.public_graphic_file_id AS graphicFileId,
        COALESCE(v.name, '') AS venueName, COALESCE(v.address, '') AS venueAddress
       FROM events e LEFT JOIN venues v ON v.id = e.venue_id
       WHERE e.is_archived = 0 AND e.is_canceled = 0 AND e.type = 'Performance' AND e.publish_on_website = 1
       ORDER BY e.starts_at DESC, e.id DESC LIMIT 100`,
    )
    .toArray()
    .map((event) => ({ ...event, isTicketingEnabled: event.isTicketingEnabled === 1 }));
  return Response.json({
    performances,
    timezone: organization.timezone,
  });
}

export function readPublicCommerceProjectionFromStore(
  storage: DurableObjectStorage,
  organizationId: string | null,
  requireDonationActivation = false,
): Response {
  const organization = identity(storage);
  if (organization?.organizationId !== organizationId) {
    return Response.json({ code: "organization_not_found" }, { status: 404 });
  }
  const performances = storage.sql
    .exec<PublicEventRow>(
      `SELECT e.id, e.title,
        (SELECT slug FROM ticket_url_names WHERE kind = 'performance' AND resource_id = e.id) AS ticketSlug,
        e.starts_at AS startsAt, e.location,
        e.advance_price_cents AS advancePriceCents,
        e.day_of_price_cents AS dayOfPriceCents, e.doors_open_time AS doorsOpenTime,
        e.is_ticketing_enabled AS isTicketingEnabled, e.ticket_sales_open_at AS ticketSalesOpenAt, e.ticket_capacity AS ticketCapacity,
        e.public_details AS publicDetails, e.public_graphic_file_id AS graphicFileId,
        COALESCE(v.name, '') AS venueName, COALESCE(v.address, '') AS venueAddress
       FROM events e LEFT JOIN venues v ON v.id = e.venue_id
       WHERE e.is_archived = 0 AND e.is_canceled = 0 AND e.type = 'Performance' AND e.is_ticketing_enabled = 1
       ORDER BY e.starts_at DESC, e.id DESC LIMIT 100`,
    )
    .toArray()
    .map((event) => ({ ...event, isTicketingEnabled: event.isTicketingEnabled === 1 }));
  const performanceIds = new Set(performances.map(({ id }) => id));
  const ticketBundles = storage.sql
    .exec<PublicTicketBundleRow>(
      `SELECT id, title,
        (SELECT slug FROM ticket_url_names WHERE kind = 'bundle' AND resource_id = ticket_bundles.id) AS ticketSlug,
        price_cents AS priceCents, capacity, sale_end_at AS saleEndAt,
        public_graphic_file_id AS graphicFileId
       FROM ticket_bundles WHERE is_active = 1 ORDER BY created_at DESC, id DESC LIMIT 100`,
    )
    .toArray()
    .map((bundle) => ({
      ...bundle,
      graphicFileId: bundle.graphicFileId ?? null,
      eventIds: storage.sql
        .exec<{ readonly [column: string]: SqlStorageValue; readonly eventId: string }>(
          `SELECT event_id AS eventId FROM ticket_bundle_events
           WHERE bundle_id = ? ORDER BY sort_order, event_id`,
          bundle.id,
        )
        .toArray()
        .map(({ eventId }) => eventId),
    }))
    .filter(
      (bundle) =>
        bundle.eventIds.length > 0 &&
        bundle.eventIds.every((eventId) => performanceIds.has(eventId)),
    );
  const row = settingsRow(storage);
  const settings = parsedSettings(row, organization.name);
  const effectiveLogoFileId = settings.logoFileId ?? organization.logoFileId;
  const additionalGraphicFileIds = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly graphicFileId: string | null }>(
      `SELECT public_graphic_file_id AS graphicFileId FROM events
       WHERE is_archived = 0 AND is_canceled = 0 AND type = 'Performance'
         AND public_graphic_file_id IS NOT NULL`,
    )
    .toArray()
    .map((event) => event.graphicFileId);
  const mediaFileIds = Array.from(
    new Set(
      [
        effectiveLogoFileId,
        settings.heroFileId,
        ...performances.map((p) => p.graphicFileId),
        ...additionalGraphicFileIds,
        ...ticketBundles.map((b) => b.graphicFileId),
      ].filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  );
  const donationSettings = storedDonationSettings(storage);
  const paymentActivationRaw =
    storage.sql
      .exec<{ readonly paymentActivationJson: string }>(
        "SELECT payment_activation_json AS paymentActivationJson FROM organization_metadata LIMIT 1",
      )
      .toArray()
      .at(0)?.paymentActivationJson ?? "{}";
  const activations = parseActivations(paymentActivationRaw);
  const checkoutDonationSetting = donationSettings.checkoutDonation;
  const checkoutDonation = checkoutDonationSetting
    ? {
        description: checkoutDonationSetting.description,
        enabled: Boolean(
          checkoutDonationSetting.enabled && (!requireDonationActivation || activations.donations),
        ),
        heading: checkoutDonationSetting.heading,
        publication: donationSettings.publication ?? null,
        suggestedAmountsCents: checkoutDonationSetting.suggestedAmountsCents,
      }
    : undefined;
  const payload = publicWebsiteProjectionPayloadSchema.parse({
    ...(checkoutDonation ? { checkoutDonation } : {}),
    mediaFileIds,
    organizationName: organization.name,
    performerLabel: rosterConfigurationFromStore(storage).performerLabel,
    performances,
    settings: {
      ...settings,
      homepage: undefined,
      // Tracking is activated only by the published website projection.
      googleAdsTagId: "",
      googleAdsConversionLabel: "",
      logoFileId: effectiveLogoFileId,
    },
    ticketBundles,
    timezone: organization.timezone,
  });
  return Response.json({
    generatedAt: new Date().toISOString(),
    organizationId: organization.organizationId,
    payload,
    version: row.publicationVersion || 1,
  });
}

// Never include an arbitrary, removed or other tenant's event ID in a publication.
function publishedHomepage(
  home: PublicWebsiteSettingsRequest["homepage"],
  eligible: ReadonlySet<string>,
) {
  if (!home?.featuredId || eligible.has(home.featuredId)) return home;
  return { ...home, featuredId: null };
}

function compatibleWebsiteSettings(
  settings: PublicWebsiteSettingsRequest,
  pages: readonly PublicWebsitePage[],
) {
  const historyPage = pages.find((page) => page.slug === "history");
  return {
    ...settings,
    pages,
    footerText: settings.footerText ?? "",
    footerEmbeds: settings.footerEmbeds ?? [],
    heroPosition: settings.heroPosition ?? { x: 50, y: 50 },
    historyText: historyPage?.body ?? "",
    pageLabels: {
      ...settings.pageLabels,
      ...(historyPage
        ? {
            history: {
              heading: historyPage.title,
              navigationLabel: historyPage.navigationLabel ?? historyPage.title.slice(0, 60),
            },
          }
        : {}),
    },
  };
}

function validateContentImages(
  storage: DurableObjectStorage,
  settings: PublicWebsiteSettingsRequest,
): Response | null {
  const ids = websiteContentImageIds(settings);
  if (ids.length > 50)
    return Response.json({ code: "website_image_limit_exceeded" }, { status: 409 });
  for (const id of [...ids, settings.heroFileId, settings.logoFileId])
    if (id && !validPublicImage(mediaFile(storage, id))) {
      return Response.json({ code: "invalid_public_website_image" }, { status: 409 });
    }
  return null;
}

type WebsiteUpdate = Extract<
  z.infer<typeof publicWebsiteOperationSchema>,
  { readonly action: "update" }
>;

function validateWebsiteEditorUpdate(
  storage: DurableObjectStorage,
  operation: WebsiteUpdate,
  current: ReturnType<typeof parsedSettings>,
): Response | null {
  if (!operation.websiteEditorOnly) return null;
  if (
    (operation.settings.googleAdsTagId ?? "") !== (current.googleAdsTagId ?? "") ||
    (operation.settings.googleAdsConversionLabel ?? "") !== (current.googleAdsConversionLabel ?? "")
  )
    return Response.json({ code: "website_editor_tracking_forbidden" }, { status: 403 });
  const prior = new Set([
    current.heroFileId,
    current.logoFileId,
    ...websiteContentImageIds(current),
  ]);
  const next = [
    operation.settings.heroFileId,
    operation.settings.logoFileId,
    ...websiteContentImageIds(operation.settings),
  ];
  if (
    next.some(
      (id) => id && !prior.has(id) && !isOwnedWebsiteUpload(storage, id, operation.actorUserId),
    )
  ) {
    return Response.json({ code: "invalid_public_website_image" }, { status: 409 });
  }
  return null;
}

function serializeExtraLinksJson(settings: PublicWebsiteSettingsRequest): string | null {
  if (
    settings.externalNavigationLinks === undefined &&
    settings.navigationOrder === undefined &&
    settings.externalWebsiteUrl === undefined &&
    settings.socialLinks === undefined &&
    settings.performancesTopSections === undefined &&
    settings.performancesBottomSections === undefined &&
    settings.performancesSectionsOnlyWhenNoUpcoming === undefined
  ) {
    return null;
  }
  return JSON.stringify({
    ...(settings.externalNavigationLinks !== undefined
      ? { externalNavigationLinks: settings.externalNavigationLinks }
      : {}),
    ...(settings.navigationOrder !== undefined
      ? { navigationOrder: settings.navigationOrder }
      : {}),
    ...(settings.externalWebsiteUrl !== undefined
      ? { externalWebsiteUrl: settings.externalWebsiteUrl }
      : {}),
    ...(settings.socialLinks !== undefined ? { socialLinks: settings.socialLinks } : {}),
    ...(settings.performancesTopSections !== undefined
      ? { performancesTopSections: settings.performancesTopSections }
      : {}),
    ...(settings.performancesBottomSections !== undefined
      ? { performancesBottomSections: settings.performancesBottomSections }
      : {}),
    ...(settings.performancesSectionsOnlyWhenNoUpcoming !== undefined
      ? {
          performancesSectionsOnlyWhenNoUpcoming: settings.performancesSectionsOnlyWhenNoUpcoming,
        }
      : {}),
  });
}

function updateSettings(
  storage: DurableObjectStorage,
  operation: WebsiteUpdate,
  organization: IdentityRow,
): Response {
  const current = parsedSettings(settingsRow(storage), organization.name);
  if (
    (operation.settings.pages !== undefined &&
      operation.settings.expectedDraftRevision === undefined) ||
    (operation.settings.expectedDraftRevision !== undefined &&
      operation.settings.expectedDraftRevision !== (current.draftRevision ?? 0)) ||
    (current.pages !== undefined && operation.settings.pages === undefined)
  ) {
    return Response.json({ code: "website_draft_conflict" }, { status: 409 });
  }
  const editorError = validateWebsiteEditorUpdate(storage, operation, current);
  if (editorError) return editorError;
  const imageError = validateContentImages(storage, operation.settings);
  if (imageError) return imageError;
  const pages = operation.settings.pages ?? normalizedPublicWebsitePages(operation.settings);
  const previousPages = new Map(
    normalizedPublicWebsitePages(current).map((page) => [page.id, page]),
  );
  if (
    pages.some(
      (page) => previousPages.has(page.id) && previousPages.get(page.id)?.slug !== page.slug,
    )
  ) {
    return Response.json({ code: "website_page_url_locked" }, { status: 409 });
  }
  const compatibleSettings = compatibleWebsiteSettings(operation.settings, pages);
  if (!publicWebsiteSettingsRequestSchema.safeParse(compatibleSettings).success) {
    return Response.json({ code: "website_settings_too_large" }, { status: 400 });
  }
  const updatedAt = new Date().toISOString();
  const nextExtraLinksJson = serializeExtraLinksJson(operation.settings);
  storage.transactionSync(() => {
    storage.sql.exec(
      `UPDATE public_website_settings SET
        homepage_json = COALESCE(?, homepage_json), hero_headline = ?, hero_subtitle = ?, about_us_text = ?, history_text = ?,
        contact_email = ?, show_branding_header_footer = ?, header_font = ?, body_font = ?,
        hero_file_id = ?, logo_file_id = ?, enabled_navigation_json = ?, updated_at = ?,
        google_ads_conversion_label = ?, google_ads_tag_id = ?, footer_text = ?, footer_embeds_json = ?,
        hero_position_x = ?, hero_position_y = ?, hero_position_zoom = ?,
        page_labels_json = ?, pages_json = ?, home_sections_json = ?, theme_json = ?, extra_links_json = ?,
        draft_revision = draft_revision + 1
       WHERE singleton = 1`,
      operation.settings.homepage ? JSON.stringify(operation.settings.homepage) : null,
      operation.settings.heroHeadline,
      operation.settings.heroSubtitle,
      operation.settings.aboutUsText,
      compatibleSettings.historyText,
      operation.settings.contactEmail,
      operation.settings.showBrandingHeaderFooter ? 1 : 0,
      operation.settings.headerFont,
      operation.settings.bodyFont,
      operation.settings.heroFileId,
      operation.settings.logoFileId,
      JSON.stringify(operation.settings.enabledNavigation),
      updatedAt,
      operation.settings.googleAdsConversionLabel ?? "",
      operation.settings.googleAdsTagId ?? "",
      operation.settings.footerText ?? "",
      JSON.stringify(operation.settings.footerEmbeds ?? []),
      operation.settings.heroPosition?.x ?? 50,
      operation.settings.heroPosition?.y ?? 50,
      operation.settings.heroPosition?.zoom ?? null,
      JSON.stringify(compatibleSettings.pageLabels),
      JSON.stringify(pages),
      operation.settings.homeSections !== undefined
        ? JSON.stringify(operation.settings.homeSections)
        : null,
      operation.settings.theme !== undefined ? JSON.stringify(operation.settings.theme) : null,
      nextExtraLinksJson,
    );
    storage.sql.exec(
      `INSERT INTO audit_events
        (id, actor_type, actor_id, action, target_type, target_id,
         request_id, change_summary, occurred_at)
       VALUES (?, 'organization_member', ?, 'organization.website.updated',
        'organization', ?, ?, ?, ?)`,
      `organization-website-updated:${operation.requestId}`,
      operation.actorUserId,
      operation.organizationId,
      operation.requestId,
      JSON.stringify({
        enabledNavigation: operation.settings.enabledNavigation,
        hasHero: operation.settings.heroFileId !== null,
        hasLogo: operation.settings.logoFileId !== null,
      }),
      updatedAt,
    );
  });
  return Response.json(parsedSettings(settingsRow(storage), organization.name));
}

function publishedOptionalSettingsFields(
  settings: z.infer<typeof publicWebsiteSettingsRequestSchema>,
) {
  return {
    ...(settings.homeSections !== undefined ? { homeSections: settings.homeSections } : {}),
    ...(settings.performancesTopSections !== undefined
      ? { performancesTopSections: settings.performancesTopSections }
      : {}),
    ...(settings.performancesBottomSections !== undefined
      ? { performancesBottomSections: settings.performancesBottomSections }
      : {}),
    ...(settings.performancesSectionsOnlyWhenNoUpcoming !== undefined
      ? {
          performancesSectionsOnlyWhenNoUpcoming: settings.performancesSectionsOnlyWhenNoUpcoming,
        }
      : {}),
    ...(settings.theme !== undefined ? { theme: settings.theme } : {}),
    ...(settings.externalNavigationLinks !== undefined
      ? { externalNavigationLinks: settings.externalNavigationLinks }
      : {}),
    ...(settings.navigationOrder !== undefined
      ? { navigationOrder: settings.navigationOrder }
      : {}),
    ...(settings.externalWebsiteUrl !== undefined
      ? { externalWebsiteUrl: settings.externalWebsiteUrl }
      : {}),
    ...(settings.socialLinks !== undefined ? { socialLinks: settings.socialLinks } : {}),
  };
}

function beginPublication(
  storage: DurableObjectStorage,
  organization: IdentityRow,
  operation: Extract<
    z.infer<typeof publicWebsiteOperationSchema>,
    { readonly action: "begin_publication" }
  >,
): Response {
  const row = settingsRow(storage);
  if (
    operation.expectedVersion !== undefined &&
    operation.expectedVersion !== row.publicationVersion
  ) {
    return Response.json({ code: "publication_version_conflict" }, { status: 409 });
  }
  const version = Math.max(row.publicationVersion, row.pendingPublicationVersion ?? 0) + 1;
  const settings = operation.scheduleSettings ?? parsedSettings(row, organization.name);
  const performances = storage.sql
    .exec<PublicEventRow>(
      `SELECT e.id, e.title,
        (SELECT slug FROM ticket_url_names WHERE kind = 'performance' AND resource_id = e.id) AS ticketSlug,
        e.starts_at AS startsAt, e.location,
        e.advance_price_cents AS advancePriceCents,
        e.day_of_price_cents AS dayOfPriceCents, e.doors_open_time AS doorsOpenTime,
        e.is_ticketing_enabled AS isTicketingEnabled, e.ticket_sales_open_at AS ticketSalesOpenAt, e.ticket_capacity AS ticketCapacity,
        e.public_details AS publicDetails, e.public_graphic_file_id AS graphicFileId,
        COALESCE(v.name, '') AS venueName, COALESCE(v.address, '') AS venueAddress
       FROM events e LEFT JOIN venues v ON v.id = e.venue_id
       WHERE e.is_archived = 0 AND e.is_canceled = 0 AND e.type = 'Performance' AND e.publish_on_website = 1
       ORDER BY e.starts_at DESC, e.id DESC LIMIT 100`,
    )
    .toArray()
    .map((event) => ({ ...event, isTicketingEnabled: event.isTicketingEnabled === 1 }));
  const publicEventIds = new Set(performances.map(({ id }) => id));
  const ticketBundles = storage.sql
    .exec<PublicTicketBundleRow>(
      `SELECT id, title,
        (SELECT slug FROM ticket_url_names WHERE kind = 'bundle' AND resource_id = ticket_bundles.id) AS ticketSlug,
        price_cents AS priceCents, capacity, sale_end_at AS saleEndAt,
        public_graphic_file_id AS graphicFileId
       FROM ticket_bundles WHERE is_active = 1 ORDER BY created_at DESC, id DESC LIMIT 100`,
    )
    .toArray()
    .map((bundle) => ({
      ...bundle,
      graphicFileId: bundle.graphicFileId ?? null,
      eventIds: storage.sql
        .exec<{ readonly [column: string]: SqlStorageValue; readonly eventId: string }>(
          `SELECT event_id AS eventId FROM ticket_bundle_events
           WHERE bundle_id = ? ORDER BY sort_order, event_id`,
          bundle.id,
        )
        .toArray()
        .map(({ eventId }) => eventId),
    }))
    .filter(
      (bundle) =>
        bundle.eventIds.length > 0 &&
        bundle.eventIds.every((eventId) => publicEventIds.has(eventId)),
    );
  const effectiveLogoFileId = settings.logoFileId ?? organization.logoFileId;
  const ticketedGraphicIds = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly graphicFileId: string | null }>(
      `SELECT public_graphic_file_id AS graphicFileId FROM events
       WHERE is_archived = 0 AND is_canceled = 0 AND type = 'Performance'
         AND is_ticketing_enabled = 1 AND public_graphic_file_id IS NOT NULL`,
    )
    .toArray()
    .map((row) => row.graphicFileId);
  const bundleGraphicIds = storage.sql
    .exec<{ readonly [column: string]: SqlStorageValue; readonly graphicFileId: string | null }>(
      `SELECT public_graphic_file_id AS graphicFileId FROM ticket_bundles
       WHERE is_active = 1 AND public_graphic_file_id IS NOT NULL`,
    )
    .toArray()
    .map((row) => row.graphicFileId);
  const mediaIds = new Set(
    [
      settings.heroFileId,
      ...websiteContentImageIds(settings),
      effectiveLogoFileId,
      ...performances.map(({ graphicFileId }) => graphicFileId),
      ...ticketedGraphicIds,
      ...bundleGraphicIds,
    ].filter((fileId): fileId is string => fileId !== null),
  );
  if (mediaIds.size > 102)
    return Response.json({ code: "website_image_limit_exceeded" }, { status: 409 });
  const media = [...mediaIds].map((fileId) => mediaFile(storage, fileId));
  if (media.some((file) => !validPublicImage(file))) {
    return Response.json({ code: "public_website_media_unavailable" }, { status: 409 });
  }
  storage.sql.exec(
    `UPDATE public_website_settings SET pending_publication_version = ? WHERE singleton = 1`,
    version,
  );
  return Response.json({
    media,
    payload: {
      mediaFileIds: [...mediaIds],
      organizationName: organization.name,
      performerLabel: rosterConfigurationFromStore(storage).performerLabel,
      performances,
      settings: {
        pageLabels: settings.pageLabels,
        googleAdsConversionLabel: settings.googleAdsConversionLabel,
        googleAdsTagId: settings.googleAdsTagId,
        footerText: settings.footerText,
        footerEmbeds: settings.footerEmbeds,
        aboutUsText: settings.aboutUsText,
        bodyFont: settings.bodyFont,
        contactEmail: settings.contactEmail,
        enabledNavigation: settings.enabledNavigation,
        headerFont: settings.headerFont,
        heroFileId: settings.heroFileId,
        homepage: publishedHomepage(settings.homepage, publicEventIds),
        heroHeadline: settings.heroHeadline,
        heroPosition: settings.heroPosition,
        heroSubtitle: settings.heroSubtitle,
        historyText: settings.historyText,
        pages: normalizedPublicWebsitePages(settings),
        ...publishedOptionalSettingsFields(settings),
        logoFileId: effectiveLogoFileId,
        showBrandingHeaderFooter: settings.showBrandingHeaderFooter,
      },
      ticketBundles,
      timezone: organization.timezone,
    },
    version,
  });
}

function completePublication(
  storage: DurableObjectStorage,
  operation: Extract<
    z.infer<typeof publicWebsiteOperationSchema>,
    { readonly action: "complete_publication" }
  >,
): Response {
  const row = settingsRow(storage);
  if (row.pendingPublicationVersion !== operation.version) {
    return Response.json({ code: "publication_version_conflict" }, { status: 409 });
  }
  storage.transactionSync(() => {
    storage.sql.exec(
      `UPDATE public_website_settings SET publication_version = ?,
        pending_publication_version = NULL, published_at = ? WHERE singleton = 1`,
      operation.version,
      operation.publishedAt,
    );
    storage.sql.exec(
      `INSERT INTO audit_events
        (id, actor_type, actor_id, action, target_type, target_id,
         request_id, change_summary, occurred_at)
       VALUES (?, 'organization_member', ?, 'organization.website.published',
        'organization', ?, ?, ?, ?)`,
      `organization-website-published:${operation.requestId}`,
      operation.actorUserId,
      operation.organizationId,
      operation.requestId,
      JSON.stringify({ version: operation.version }),
      operation.publishedAt,
    );
  });
  return Response.json({ publishedAt: operation.publishedAt, version: operation.version });
}

export async function managePublicWebsiteInStore(
  storage: DurableObjectStorage,
  request: Request,
): Promise<Response> {
  return managePublicWebsiteOperationInStore(storage, await request.json().catch(() => null));
}

export function managePublicWebsiteOperationInStore(
  storage: DurableObjectStorage,
  input: unknown,
): Response {
  const parsed = publicWebsiteOperationSchema.safeParse(input);
  if (!parsed.success) {
    return Response.json({ code: "invalid_public_website_operation" }, { status: 400 });
  }
  const organization = identity(storage);
  if (organization?.organizationId !== parsed.data.organizationId) {
    return Response.json({ code: "organization_identity_conflict" }, { status: 409 });
  }
  if (parsed.data.action === "update") {
    return updateSettings(storage, parsed.data, organization);
  }
  if (parsed.data.action === "begin_publication") {
    return beginPublication(storage, organization, parsed.data);
  }
  return completePublication(storage, parsed.data);
}
