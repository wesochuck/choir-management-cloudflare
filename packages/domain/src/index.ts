export type DomainErrorCode =
  | "conflict"
  | "forbidden"
  | "not_found"
  | "profile_link_required"
  | "unauthorized"
  | "validation_failed";

export { sortMusicMovements, expandMusicSelections } from "./musicMovementOrder";

export interface DomainError {
  readonly code: DomainErrorCode;
  readonly message: string;
}

export type DomainResult<T> =
  { readonly ok: true; readonly value: T } | { readonly error: DomainError; readonly ok: false };

export function success<T>(value: T): DomainResult<T> {
  return { ok: true, value };
}

export function failure(code: DomainErrorCode, message: string): DomainResult<never> {
  return { error: { code, message }, ok: false };
}

export function isPerformer(profile: { readonly voicePart: string | null }): boolean {
  return Boolean(profile.voicePart?.trim());
}

export {
  matchSeatingTemplate,
  normalizeSeatingName,
  equivalentSeatingFormation,
  importedSeatingFormation,
} from "./seatingImport";

export {
  datePartInTimeZone,
  formatClockTime12Hour,
  formatTimezoneName,
  formatTimezoneOption,
  isValidTimeZone,
  callTimeAfterStart,
  doorsOpenTimeAfterStart,
  utcToZonedLocalDateTime,
  zonedLocalDateTimeToUtc,
} from "./calendarTime";
export {
  selectDefaultEvent,
  selectDefaultPerformance,
  type PerformanceSelectionCandidate,
} from "./performanceSelection";
export {
  inspectRosterCsv,
  mapRosterCsvColumns,
  parseRosterCsv,
  parseRosterCsvWithColumns,
  renderRosterCsv,
  resolveVoicePartLabel,
  RosterCsvError,
  rosterCsvColumnForHeader,
  rosterCsvColumnOptions,
  type ConfiguredVoicePartReference,
  type RosterCsvImportProfile,
  type RosterCsvPresentColumns,
  type RosterCsvProfile,
  type RosterCsvColumnWarning,
  type RosterCsvInspection,
} from "./rosterCsv";
export { defaultRosterConfiguration } from "./rosterConfiguration";
export {
  getAssignableVoiceParts,
  rosterAssignmentConversion,
  type RosterSectionLike,
  type RosterVoicePartLike,
} from "./rosterStructure";
export {
  addCalendarDays,
  calculateOnBreakInactiveAt,
  calculateRsvpDeadline,
  endOfLocalDate,
  evaluateProfileStatus,
  isEmergencyRsvpCancelOpen,
  isMissedPerformance,
  isRsvpDeadlinePassed,
  rsvpDeadlineFromDate,
  performanceHasEnded,
  startOfLocalDate,
  type AttendanceStatus,
  type AutomatedProfileStatus,
  type PerformanceAutomationRecord,
  type ProfileAutomationSnapshot,
  type ProfileStatusEvaluation,
  type RsvpDeadline,
  type RsvpStatus,
  type StatusAutomationConfiguration,
} from "./statusAutomation";
export { eventRsvpExportFilename, renderEventRsvpCsv } from "./eventRsvpCsv";
export type { EventRsvpExportSort, EventRsvpStatus } from "./eventRsvpCsv";
export {
  getDirectoryListingReason,
  isProfileDirectoryListed,
  type DirectoryListingCandidate,
} from "./directoryListing";
export {
  getFirstName,
  getInitials,
  getLastName,
  getUniqueDisplayNames,
  lastNameSortKey,
  type DisplayNamed,
} from "./name";
export {
  computeDurationAutoFillDecision,
  computeExpectedTrackDuration,
  formatDetectedDuration,
  initialDurationAutoFillState,
  type DurationAutoFillDecision,
  type DurationAutoFillState,
} from "./durationAutoFill";
export {
  chunkMusicTrackImport,
  computeMusicTrackImportAttemptLease,
  computeMusicTrackImportExpiries,
  isRecoverableImportSessionState,
  isTerminalImportSessionState,
  MUSIC_TRACK_IMPORT_ABSOLUTE_EXPIRY_SECONDS,
  MUSIC_TRACK_IMPORT_ATTEMPT_LEASE_SECONDS,
  MUSIC_TRACK_IMPORT_CLEANUP_BATCH_SIZE,
  MUSIC_TRACK_IMPORT_CLEANUP_RETRY_MAX_SECONDS,
  MUSIC_TRACK_IMPORT_CLEANUP_RETRY_MIN_SECONDS,
  MUSIC_TRACK_IMPORT_CLEANUP_SWEEP_LIMIT,
  MUSIC_TRACK_IMPORT_COMMIT_CHUNK_SIZE,
  MUSIC_TRACK_IMPORT_DIAGNOSTIC_RETENTION_SECONDS,
  MUSIC_TRACK_IMPORT_IDLE_EXPIRY_SECONDS,
  MUSIC_TRACK_IMPORT_MAX_BYTES,
  MUSIC_TRACK_IMPORT_MAX_ITEMS,
  MUSIC_TRACK_IMPORT_ORPHAN_ALERT_AFTER_SECONDS,
  MUSIC_TRACK_IMPORT_UPLOAD_CONCURRENCY,
  musicTrackImportCleanupJobIdempotencyKey,
  type MusicTrackImportSessionRuntimeState,
} from "./musicTrackImport";
export {
  calculateMusicFolderCounts,
  deriveMusicFolderStatus,
  musicFolderReportFilename,
  normalizeFolderNumber,
  normalizedFolderNumberKey,
  renderMusicFolderReportCsv,
  sortMusicFolderProfiles,
  type MusicFolderCountRow,
  type MusicFolderCsvRow,
  type MusicFolderProfileSortValue,
  type MusicFolderReportCounts,
  type MusicFolderReportStatus,
} from "./musicFolderReport";
export type { CsvColumnMapping } from "./csvMapping";
export {
  MusicCsvError,
  inspectMusicCsv,
  mapMusicCsvColumns,
  musicCsvHeader,
  musicCsvColumnForHeader,
  musicCsvColumnOptions,
  type MusicCsvParseResult,
  parseMusicCsv,
  parseMusicCsvWithRows,
  renderMusicCsv,
  selectMusicCsvColumns,
  type MusicCsvColumnWarning,
  type MusicCsvInspection,
  type MusicCsvPiece,
  type MusicCsvTrackOrder,
} from "./musicCsv";
export { calculateSeatingSuggestions, isSeatingSectionMismatch } from "./seatingAlgorithm";
export type { SeatingFormationStrategy } from "./seatingAlgorithm";
export { defaultSeatingConfiguration } from "./seatingConfiguration";
export {
  addRow,
  addSeat,
  clearSeatAssignment,
  moveAssignment,
  removeRow,
  removeSeat,
  swapAssignments,
  unassignProfile,
  type SeatingKeyMap,
  type SeatingLayoutState,
} from "./seatingLayout";
export {
  canInsertSetListCustomEntryAt,
  calculateSetListDuration,
  calculateSetListTiming,
  calculateSetListTransitionCount,
  formatSetListDuration,
  hasSetListPiece,
  isSetListQuickCue,
  isSetListSongItem,
  moveSetListItem,
  normalizeSetListDuration,
  parseSetListDuration,
  type SetListDurationItem,
  type SetListTimingBreakdown,
  type SetListTimingItem,
} from "./setList";
export {
  CommunicationRenderLimitError,
  DEFAULT_COMMUNICATION_RENDER_BODY_LIMIT,
  DEFAULT_COMMUNICATION_RENDER_SUBJECT_LIMIT,
  ORGANIZATION_LOGO_RENDER_TOKEN,
  communicationDeliveryIssueGuidance,
  communicationDeliveryIssueKind,
  communicationDeliveryIssueLabel,
  communicationFailureCategory,
  communicationReach,
  formatCommunicationCalendarDate,
  formatCommunicationEventDate,
  formatCommunicationEventLocation,
  formatCommunicationSetList,
  resolveCommunicationSetList,
  type CommunicationSetListEventLike,
  type CommunicationSetListItemLike,
  maskCommunicationDestination,
  renderCommunicationTemplate,
  renderOrganizationLogoPlaceholder,
  replaceBoundedPattern,
  summarizeCommunicationDeliveries,
  type CommunicationDeliveryIssueKind,
  type CommunicationEventLocationInput,
  type CommunicationFailureCategory,
  type CommunicationRenderLimits,
  type DeliveryChannel,
  type DeliveryRecord,
  type DeliveryStatus,
  type FormatCommunicationEventLocationOptions,
  type ReachableRecipient,
  type RenderCommunicationTemplateOptions,
} from "./communications";
export {
  dedupeCommunicationCandidates,
  type CommunicationRecipientCandidate,
  type CommunicationRecipientSubjectKind,
  type ResolvedCommunicationRecipient,
} from "./communicationRecipients";
export {
  deriveContactDisplayName,
  deriveDisplayName,
  hasAcceptableContactIdentity,
  mergeContactCommunicationPreferenceStatus,
  mergeContactCommunicationStatus,
  mergeContactConsentStatus,
  normalizeContactEmail,
  normalizeContactPhone,
  normalizeEmail,
  normalizePhone,
  type ContactConsentStatus,
  type ContactConsentStatusWithSuppression,
  type ContactIdentityInput,
} from "./contacts";
export {
  CONTACT_IMPORT_BATCH_SIZE,
  CONTACT_IMPORT_MAX_BYTES,
  CONTACT_IMPORT_MAX_CELL_LENGTH,
  CONTACT_IMPORT_MAX_HEADERS,
  CONTACT_IMPORT_MAX_LISTS,
  CONTACT_IMPORT_ROWS_MAX,
  CONTACT_IMPORT_TARGETS,
  ContactImportError,
  applyContactImportMapping,
  contactImportDedupeKey,
  contactImportRetryDelaySeconds,
  mergeContactImportIntoExisting,
  parseContactImportCsv,
  parseContactImportStatus,
  previewContactImport,
  renderContactImportErrorCsv,
  shouldOverwriteWithImportValue,
  suggestContactImportMapping,
  validateContactImportMapping,
  validateContactImportRecord,
  type ContactImportErrorCode,
  type ContactImportParsedCsv,
  type ContactImportParsedRow,
  type ContactImportPreview,
  type ContactImportPreviewContext,
  type ContactImportRecord,
  type ContactImportResult,
  type ContactImportRowClassification,
  type ContactImportRowOutcome,
  type ContactImportTarget,
  type ContactImportValidatedRow,
  type ContactImportErrorRow,
} from "./contactImport";
export {
  RSVP_LINKS_PLACEHOLDER,
  communicationEventInternalDetailsPlaceholderKeys,
  communicationRecipientNamePlaceholderKeys,
  communicationPlaceholderDefinitions,
  determineCommunicationPlaceholderContext,
  extractCommunicationPlaceholders,
  findCommunicationPlaceholderDefinition,
  getRsvpClosedCommunicationWarning,
  getRsvpIneligibleRecipientsWarning,
  hasEventDependentCommunicationPlaceholders,
  isPlaceholderCompatibleWithAudience,
  isPlaceholderCompatibleWithChannel,
  removeCommunicationPlaceholder,
  templateMatchesCommunicationContext,
  validateCommunicationContext,
  visibleCommunicationPlaceholders,
  type CommunicationAudienceLike,
  type CommunicationAudienceTarget,
  type CommunicationChannel,
  type CommunicationContextIssue,
  type CommunicationEventPromotionLike,
  type CommunicationPlaceholderCategory,
  type CommunicationPlaceholderDefinition,
  type CommunicationPlaceholderContext,
  type CommunicationTemplateLike,
  type RsvpClosedCommunicationWarning,
  type RsvpIneligibleRecipientsWarning,
} from "./communicationPlaceholders";
export {
  canTransitionTicketPurchase,
  isValidTicketDiscountValue,
  normalizeDiscountCode,
  remainingTicketCapacity,
  renderDoorWillCallCsv,
  renderTicketWillCallCsv,
  ticketOrderQuote,
  ticketBundleSaleEnd,
  ticketEventSaleEnd,
  ticketProcessingFeeCents,
  ticketUnitPriceCents,
  defaultTransactionFeeSettings,
  transactionProcessingFeeCents,
  doorWillCallFilename,
  ticketWillCallFilename,
  ticketCheckoutLineItems,
  calculatePaymentFinancialSummary,
  type DoorWillCallRow,
  type FinancialOrderInput,
  type PaymentFinancialSummary,
  type TicketCheckoutLineItemsInput,
  type TicketPriceInput,
  type TicketDiscountInput,
  type TicketDiscountType,
  type TicketOrderQuote,
  type TransactionFeeSettings,
  type TicketWillCallRow,
} from "./ticketing";
export { isSupportedPaidCheckoutAmount, MINIMUM_PAID_CHECKOUT_CENTS } from "./checkoutAmount";
export {
  attendanceReportFilename,
  renderAttendanceReportCsv,
  type AttendanceReportInput,
  type AttendanceReportSinger,
  type AttendanceExportSort,
} from "./attendanceReportCsv";
export { donationExportFilename, renderDonationCsv, type DonationExportRow } from "./donationCsv";
export {
  buildDonorSuggestions,
  filterDonorSuggestions,
  type DonorSuggestion,
  type DonorSuggestionMemberInput,
  type DonorSuggestionPatronInput,
  type DonorSuggestionSource,
  type DonorSuggestionTicketBuyerInput,
} from "./donorSuggestions";
export {
  addDaysToDateOnly,
  addDaysToIsoDateTime,
  addMonthsToDateOnly,
  compareDateOnly,
  COMPLIANCE_REMINDER_LEAD_DAYS,
  complianceTaskStatus,
  isValidDateOnlyString,
  nextDueDateFromCompletion,
} from "./complianceRecurrence";
export {
  defaultPollExpirationAt,
  pollArchiveDueAt,
  POLL_ARCHIVE_DELAY_DAYS,
  POLL_EXPIRATION_DEFAULT_DAYS,
} from "./polls";
export {
  eventReminderPreferenceKind,
  type EventReminderPreferenceKind,
} from "./reminderPreferences";
export {
  canSetDonationThankYouStatus,
  canTransitionDonation,
  isProgramAdEligible,
  type DonationInput,
  type DonationRecord,
  type DonationStatus,
  type DonationTributeType,
  type PatronRecord,
} from "./donations";
export {
  renderRepertoireReportCsv,
  repertoireReportFilename,
  type RepertoireReportInput,
  type RepertoireReportPiece,
} from "./repertoireReportCsv";
export { canTransitionDues, type DuesRecord, type DuesStatus, type SeasonInput } from "./seasons";
export {
  areAuditionDatesPassed,
  type AuditionSettingsLike,
  type AuditionSlotLike,
} from "./auditions";
export { MODULE_DEFINITIONS, resolveModuleEnabled, nextSetupStep, isSetupComplete } from "./setup";
export type {
  ModuleCategory,
  ModuleDefinition,
  SetupStep,
  SetupProgress,
  OrganizationSetup,
} from "./setup";
export {
  compareStripePaymentToLocalCandidate,
  type LocalPaymentCandidate,
  type ReconciliationComparisonResult,
  type ReconciliationLookupError,
  type StripePaymentSnapshot,
  type StripeReconciliationAction,
  type StripeReconciliationClassification,
} from "./stripeReconciliation";
export {
  evaluateMemberRoleChange,
  allowedRoleOptionsForActor,
  type CanChangeMemberRoleParams,
  type RoleChangeDecision,
  type RoleChangeFailureReason,
} from "./organizationMemberships";

export { withCsvExportTimestamp } from "./csvRows";
export { timestampedExportFilename } from "./exportFilename";
export {
  digitalScoreFileName,
  memberCanAccessPiece,
  memberCanAccessScoreFile,
  resolveEffectiveSetList,
  resolveMemberScoreFile,
  scoreDescription,
  SCORE_BUNDLE_MAX_BYTES,
  SCORE_MAX_BYTES,
  SCORE_MIME_TYPE,
  STANDARD_SCORE_KEYS,
  type ResolvedPieceScore,
  type ScoreAccessEvent,
  type ScoreAccessPiece,
  type ScoreAccessSetListItem,
} from "./digitalScore";
export {
  learningTrackFileName,
  type LearningTrackFileNameContext,
  type LearningTrackFileNameRoster,
} from "./learningTrackFilename";

export * from "./practiceTrackMatching";
export {
  DEFAULT_ID3_MAX_BUDGET_BYTES,
  parseId3MetadataFromBytes,
  parseId3MetadataFromReader,
  type AsyncByteSliceReader,
  type ParsedId3Metadata,
} from "./id3Metadata";

export { ticketSlugBase, ticketSalesPath, isTicketEventShareable } from "./ticketLinks";
export {
  DOOR_ACCESS_EXPIRY_AFTER_START_SECONDS,
  doorAccessCodePattern,
  doorAccessExpiresAtSeconds,
  doorAccessPathSlug,
  doorAccessSlug,
  isDoorAccessPath,
} from "./doorAccessLinks";
export {
  isPracticePlayerPath,
  practiceShareCodePattern,
  practiceSharePathSlug,
  practiceShareSlug,
} from "./practiceLinks";
export { availableTicketBundlesForEvent } from "./ticketing";
export { coverImageOverflow, shiftCoverImagePosition } from "./imagePosition";

export { eventWebsiteVisibility } from "./eventWebsiteVisibility";

export { prioritizeTicketedPerformances } from "./performanceOrdering";
export * from "./loudness";
export * from "./publicDocuments";

export { hasAttendanceWarning } from "./attendanceWarning";

export {
  parseWebsiteContentImage,
  formatWebsiteContentImage,
  websiteImageSelection,
  websiteContentImageIds,
  type WebsiteContentImage,
} from "./websiteContentImages";
export { isUnusualTime } from "./unusualTime";

export {
  UPCOMING_PERFORMANCES_EMPTY_FALLBACK,
  UPCOMING_PERFORMANCES_PLACEHOLDER,
  filterUpcomingPerformances,
  formatUpcomingPerformancesList,
  replaceUpcomingPerformancesPlaceholder,
  shouldIncludeUnpublishedUpcomingPerformances,
  usesUpcomingPerformancesPlaceholder,
  type UpcomingPerformanceListItem,
} from "./upcomingPerformances";
export * from "./donationPublications";
export * from "./donationRecognition";
export * from "./donationThankYou";
export * from "./checkoutReminders";
export * from "./checkoutReminderTemplates";
export {
  getSystemCommunicationTemplateByKey,
  getSystemCommunicationTemplateDefault,
  isSystemCommunicationTemplateId,
  systemCommunicationTemplateDefaults,
  systemCommunicationTemplateHref,
  systemCommunicationTemplateIds,
  systemCommunicationTemplateRegistry,
  type SystemCommunicationTemplateChannel,
  type SystemCommunicationTemplateDefault,
  type SystemCommunicationTemplateKey,
} from "./systemCommunicationTemplates";
export { buildVenueMapsUrl } from "./venueMaps";
export {
  INBOUND_ROUTING_CODE_LENGTH,
  audienceFromInboundEmailAlias,
  buildInboundRoutingTag,
  formatInboundEmailAddress,
  formatInboundRsvpFilterLabel,
  generateInboundRoutingCode,
  parseInboundRecipientTag,
  summarizeInboundAliasTarget,
  type InboundEmailAliasTargetLike,
} from "./inboundEmail";
export * from "./bookkeeping";
