# Application CSV Contracts

These contracts govern CSV import and export behavior in the Cloudflare application and are part of
Organization Export. CSV writers must use RFC 4180-style double-quote escaping for dynamic text and
retain the stored value `Idle`; the UI may display that value as “On Break.” Roster-related exports
use the Organization's configured Performer label, with `Performer` as the fallback; imports
continue to recognize legacy `Voice Part` aliases.

| Contract           | Header order                                                                                                          | Reference implementation                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Roster             | `Name,Last Name,Email,Phone,<Performer label>,Status,ID`                                                              | `apps/worker/src/routes/organizationProfileRecords.ts`                        |
| Music library      | `Title,Composer,Arranger,Copies,Catalog ID,Duration,Voicing,Applies To,Genres,Purchase Date,Notes,Practice Tracks,ID` | `apps/worker/src/routes/organizationMusicCatalog.ts`                          |
| Event RSVP roster  | `Name,Section,<Performer label>,Event Title,RSVP Status`                                                              | `apps/worker/src/routes/eventsRoutes.ts`                                      |
| Donations          | `ID,Donor Name,Donor Email,Amount,Tribute,Tribute Name,Anonymous,Status,Date`                                         | `apps/worker/src/routes/donationsRoutes.ts`                                   |
| Attendance report  | `Name,<Performer label>,Absences,Presence Count,Total Rehearsals,Attendance Rate %`                                   | `apps/worker/src/routes/reportsRoutes.ts`                                     |
| Repertoire history | `Title,Composer,Arranger,Catalog ID,Total Performances,Last Performed`                                                | `apps/worker/src/routes/reportsRoutes.ts`                                     |
| Will call          | `Name,Last Name,Quantity,Status,Order #,Paid,Buyer Email,Created,Type,ID`                                             | `packages/domain/src/ticketing.ts` (`renderTicketWillCallCsv`)                |
| Door will call     | `Name,Last Name,Quantity,Status,Type`                                                                                 | `packages/domain/src/ticketing.ts` (`renderDoorWillCallCsv`)                  |
| Bookkeeping ledger | `Entry ID,Date,Account,Type,Reference,Amount,Category,Event,Payee,Memo,Split Line,Source,Status,Reconciled`           | `packages/domain/src/bookkeeping/ledgerCsv.ts` (`renderBookkeepingLedgerCsv`) |

## Export timestamp

Every downloaded or emailed CSV ends with one quoted metadata record, for example
`"Export created at 2026-12-13 09:05:09 AM EST (America/New_York)"`. Use the Organization calendar
timezone for the footer and CSV filename, including the daylight saving offset in effect at
creation. Older UTC footers remain importable. Use `withCsvExportTimestamp` once at file creation,
after the last group or header-only report and before checking the final byte size. Preserve the
writer's line endings. This record is excluded from data row counts. The shared CSV reader skips
only a matching single-field final record, including during import previews and column mapping.

## Structural behavior

- Roster import accepts the standard header (with or without the trailing `ID` column). When a row
  contains a valid `ID` UUID matching an existing Profile in the Organization, import updates only
  the columns present in the CSV according to the selected mode (`fill_blanks` by default,
  `overwrite_non_blank`, or `full_sync`) while preserving unexported settings such as notification
  preferences, directory visibility, photo, and account access. Unknown or duplicate `ID` values and
  conflicting contact emails produce row conflicts rather than creating duplicates. Rows without an
  `ID` create Profiles when `createNew` is enabled (the default) and are skipped otherwise. The
  endpoint supports `dryRun=true` for a non-mutating preview and validates at most 500 rows and 2 MB
  before one Organization-store transaction.
- Roster and event RSVP exports append a blank line, a `Section Leaders` marker, the header again,
  and section-leader rows when section leaders exist.
- Event RSVP rows are grouped in Yes, No, and Pending order and preserve the group labels defined by
  the specification.
- Music genres, applicability values, and practice tracks are semicolon-delimited inside one field.
  `Practice Tracks` is export-only and ignored on import: it is blank when a piece has no practice
  tracks, renders `tutti` as `Tutti`, and orders keys with `Tutti` first, then configured section
  and voice-part order, then any remaining keys alphabetically.
- Music import accepts the standard header (with or without the trailing `ID` column), quoted
  commas, escaped quotes, and multiline notes. When a row contains a valid `ID` UUID matching an
  existing piece in the Organization, import updates metadata only according to the selected mode
  (`fill_blanks` by default, `overwrite_non_blank`, or `full_sync`) while preserving `parentId`,
  `movementOrder`, `trackFileIds`, and `scoreFileIds`. Unknown or duplicate `ID` values produce row
  errors rather than creating duplicates. Rows without an `ID` create top-level works when
  `createNew` is enabled (the default) and are skipped otherwise. The endpoint supports
  `dryRun=true` for a non-mutating preview and validates at most 500 rows and 2 MB before one
  Organization-store transaction.
- Music duration is normalized to seconds in storage and exports as `MM:SS` or `H:MM:SS`. The
  `Voicing` column remains present and blank because configured section applicability is represented
  by `Applies To` in the schema.
- Donations place non-anonymous rows first and insert an `ANONYMOUS DONORS` separator before
  anonymous rows.
- Will-call `Type` is either `Single` or `Bundle`. Sort all names by surname, then full name and ID.
  Ordinary paid orders have one `Paid` row. Named gifts have a buyer row (`Gift for <recipient>`)
  with blank Quantity and Paid, and a recipient row (`Gift from <buyer>`) carrying both values. Both
  rows share the buyer email, full purchase ID and Order # (a # followed by the first eight
  uppercase ID characters, using the full ID for duplicate prefixes within the export).
- Attendance filenames use the performance title with whitespace replaced by underscores.
- Bookkeeping ledger CSV expands split entries into one row per split line sharing the parent
  `Entry ID` and recording `N of M` in `Split Line`, so summing `Amount` equals the exact net ledger
  total with no double-counting. Text fields starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are
  neutralized with a leading single quote to prevent spreadsheet formula injection.
- Dates, enum spellings, blank fields, quote escaping, filenames, group ordering, and section-leader
  duplication require fixture tests.
