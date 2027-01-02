import { emailAddressSchema } from "@choir/contracts";
import { mapCsvColumns, type CsvColumnMapping } from "./csvMapping";
import { CsvRowsError, escapeCsvField, parseCsvRows } from "./csvRows";
import { getLastName } from "./name";

export interface RosterCsvProfile {
  readonly displayName: string;
  readonly email: string;
  readonly globalStatus: "Active" | "Idle" | "Inactive";
  readonly id?: string;
  readonly isSectionLeader: boolean;
  readonly phone: string;
  readonly voicePart: string;
}

export interface RosterCsvImportProfile {
  readonly displayName: string;
  readonly email: string;
  readonly globalStatus: "Active" | "Idle" | "Inactive";
  readonly id?: string;
  readonly isSectionLeader: boolean;
  readonly notes: string;
  readonly phone: string;
  readonly voicePart: string;
}

export interface RosterCsvPresentColumns {
  readonly email: boolean;
  readonly notes: boolean;
  readonly phone: boolean;
  readonly sectionLeader: boolean;
  readonly status: boolean;
  readonly voicePart: boolean;
}

export interface ConfiguredVoicePartReference {
  readonly fullName: string;
  readonly label: string;
}

export function resolveVoicePartLabel(
  rawVoicePart: string,
  configuredVoiceParts: readonly ConfiguredVoicePartReference[],
): { matched: true; canonicalLabel: string } | { matched: false } {
  const trimmed = rawVoicePart.trim();
  if (trimmed === "") {
    return { matched: true, canonicalLabel: "" };
  }
  const normalized = trimmed.toLowerCase();
  const matchedByLabel = configuredVoiceParts.find(
    (vp) => vp.label.trim().toLowerCase() === normalized,
  );
  if (matchedByLabel) {
    return { matched: true, canonicalLabel: matchedByLabel.label };
  }
  const matchedByName = configuredVoiceParts.find(
    (vp) => vp.fullName.trim().toLowerCase() === normalized,
  );
  if (matchedByName) {
    return { matched: true, canonicalLabel: matchedByName.label };
  }
  return { matched: false };
}

export class RosterCsvError extends Error {
  constructor(
    message: string,
    readonly row: number | null = null,
  ) {
    super(message);
    this.name = "RosterCsvError";
  }
}

export const rosterCsvColumnOptions = [
  "Name",
  "Last Name",
  "Email",
  "Phone",
  "Voice Part",
  "Status",
  "Notes",
  "Section Leader",
  "ID",
] as const;

function parseRows(csv: string): string[][] {
  try {
    return parseCsvRows(csv);
  } catch (error: unknown) {
    if (error instanceof CsvRowsError) {
      throw new RosterCsvError(error.message);
    }
    throw error;
  }
}

export function rosterCsvColumnForHeader(
  headerValue: string,
  performerLabel = "Performer",
): string | null {
  const normalized = headerValue.trim().toLowerCase();
  const normalizedPerformerLabel = performerLabel.trim().toLowerCase();
  if (normalizedPerformerLabel && normalized === normalizedPerformerLabel) return "Voice Part";
  if (["name", "singer", "singer name", "full name"].includes(normalized)) return "Name";
  if (["last name", "last_name", "surname"].includes(normalized)) return "Last Name";
  if (["email", "e-mail", "email address"].includes(normalized)) return "Email";
  if (["phone", "cell", "mobile", "telephone"].includes(normalized)) return "Phone";
  if (["voice part", "voice", "part", "section"].includes(normalized)) return "Voice Part";
  if (["status", "global status"].includes(normalized)) return "Status";
  if (["notes", "note", "comments"].includes(normalized)) return "Notes";
  if (["section leader", "is section leader"].includes(normalized)) return "Section Leader";
  if (["id", "profile id"].includes(normalized)) return "ID";
  return null;
}

function columnIndex(headers: readonly string[], column: string, performerLabel: string): number {
  return headers.findIndex(
    (candidate) => rosterCsvColumnForHeader(candidate, performerLabel) === column,
  );
}

function valueAt(row: readonly string[], index: number): string {
  return index < 0 ? "" : (row[index]?.trim() ?? "");
}

function parseStatus(value: string, row: number): RosterCsvImportProfile["globalStatus"] {
  const normalized = value.toLowerCase().replaceAll(/[^a-z]/g, "");
  if (!normalized || normalized === "active" || normalized === "current") return "Active";
  if (["idle", "onbreak", "future"].includes(normalized)) return "Idle";
  if (normalized === "inactive") return "Inactive";
  throw new RosterCsvError(`Status "${value}" is not recognized.`, row);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseProfileId(value: string, row: number): string | undefined {
  if (!value) return undefined;
  if (!UUID_PATTERN.test(value)) {
    throw new RosterCsvError("ID must be a valid UUID.", row);
  }
  return value.toLowerCase();
}

function profileKey(name: string, email: string, id?: string): string {
  return id ? `id\0${id.toLowerCase()}` : `${name.toLowerCase()}\0${email.toLowerCase()}`;
}

function isSectionLeaderMarkerRow(row: readonly string[]): boolean {
  return (
    row[0]?.trim().toLowerCase() === "section leaders" &&
    (row.length === 1 || row.slice(1).every((cell) => cell.trim() === ""))
  );
}

export function parseRosterCsvWithColumns(
  csv: string,
  maximumRows = 500,
  performerLabel = "Performer",
  configuredVoiceParts?: readonly ConfiguredVoicePartReference[],
): {
  readonly presentColumns: RosterCsvPresentColumns;
  readonly profiles: RosterCsvImportProfile[];
} {
  const rows = parseRows(csv.replace(/^\uFEFF/, ""));
  const [headerRow, ...remaining] = rows;
  if (!headerRow) throw new RosterCsvError("The CSV is empty.");
  const headers = headerRow.map((value) => value.toLowerCase());
  const nameIndex = columnIndex(headers, "Name", performerLabel);
  if (nameIndex < 0) throw new RosterCsvError("The CSV requires a Name column.");
  const emailIndex = columnIndex(headers, "Email", performerLabel);
  const phoneIndex = columnIndex(headers, "Phone", performerLabel);
  const voicePartIndex = columnIndex(headers, "Voice Part", performerLabel);
  const statusIndex = columnIndex(headers, "Status", performerLabel);
  const notesIndex = columnIndex(headers, "Notes", performerLabel);
  const leaderIndex = columnIndex(headers, "Section Leader", performerLabel);
  const idIndex = columnIndex(headers, "ID", performerLabel);
  const sectionLeaderMarker = remaining.findIndex(isSectionLeaderMarkerRow);
  const profileRows = sectionLeaderMarker < 0 ? remaining : remaining.slice(0, sectionLeaderMarker);
  const leaderRows = sectionLeaderMarker < 0 ? [] : remaining.slice(sectionLeaderMarker + 2);
  if (profileRows.length > maximumRows) {
    throw new RosterCsvError(
      `Roster CSV files may contain at most ${String(maximumRows)} Profiles.`,
    );
  }
  const leaders = new Set(
    leaderRows.map((row) =>
      profileKey(
        valueAt(row, nameIndex),
        valueAt(row, emailIndex),
        valueAt(row, idIndex) || undefined,
      ),
    ),
  );
  const profiles = profileRows.map((row, index) => {
    const rowNumber = index + 2;
    const displayName = valueAt(row, nameIndex);
    const email = valueAt(row, emailIndex);
    const id = parseProfileId(valueAt(row, idIndex), rowNumber);
    if (!displayName)
      throw new RosterCsvError("Every imported Profile requires a name.", rowNumber);
    if (email && !emailAddressSchema.safeParse(email).success) {
      throw new RosterCsvError(`Email "${email}" is not valid.`, rowNumber);
    }
    if (valueAt(row, phoneIndex).length > 50)
      throw new RosterCsvError("Phone may contain at most 50 characters.", rowNumber);
    const explicitLeader = valueAt(row, leaderIndex).toLowerCase();
    const rawVoicePart = valueAt(row, voicePartIndex);
    let voicePart = rawVoicePart;
    if (configuredVoiceParts && rawVoicePart !== "") {
      const resolution = resolveVoicePartLabel(rawVoicePart, configuredVoiceParts);
      if (!resolution.matched) {
        const configuredList = configuredVoiceParts.map((vp) => vp.label).join(", ");
        throw new RosterCsvError(
          `Unrecognized voice part "${rawVoicePart}" on row ${String(rowNumber)}. Configured voice parts: ${configuredList}.`,
          rowNumber,
        );
      }
      voicePart = resolution.canonicalLabel;
    }
    return {
      displayName,
      email,
      globalStatus: parseStatus(valueAt(row, statusIndex), rowNumber),
      ...(id ? { id } : {}),
      isSectionLeader:
        ["1", "true", "yes", "y"].includes(explicitLeader) ||
        leaders.has(profileKey(displayName, email, id)),
      notes: valueAt(row, notesIndex),
      // Undo only the export safety prefix on a telephone number; formulas stay escaped on export.
      phone: valueAt(row, phoneIndex).replace(/^'(?=\+[\d ().-]+$)/, ""),
      voicePart,
    };
  });
  return {
    presentColumns: {
      email: emailIndex >= 0,
      notes: notesIndex >= 0,
      phone: phoneIndex >= 0,
      sectionLeader: leaderIndex >= 0 || sectionLeaderMarker >= 0,
      status: statusIndex >= 0,
      voicePart: voicePartIndex >= 0,
    },
    profiles,
  };
}

export function parseRosterCsv(
  csv: string,
  maximumRows = 500,
  performerLabel = "Performer",
  configuredVoiceParts?: readonly ConfiguredVoicePartReference[],
): RosterCsvImportProfile[] {
  return parseRosterCsvWithColumns(csv, maximumRows, performerLabel, configuredVoiceParts).profiles;
}

export interface RosterCsvColumnWarning {
  readonly header: string;
  readonly message: string;
  readonly rows?: readonly number[];
  readonly sourceIndex: number;
}

export interface RosterCsvInspection {
  readonly fatalError: string | null;
  readonly headers: readonly string[];
  readonly rowCount: number;
  readonly samples?: readonly (readonly string[])[];
  readonly warnings: readonly RosterCsvColumnWarning[];
}

function findInvalidVoicePartWarnings(
  profileRows: readonly string[][],
  headers: readonly string[],
  voicePartIndex: number,
  configuredVoiceParts: readonly ConfiguredVoicePartReference[],
): readonly RosterCsvColumnWarning[] {
  const invalidRows: { rowNumber: number; value: string }[] = [];
  profileRows.forEach((row, index) => {
    const value = valueAt(row, voicePartIndex);
    if (value !== "") {
      const resolution = resolveVoicePartLabel(value, configuredVoiceParts);
      if (!resolution.matched) {
        invalidRows.push({ rowNumber: index + 2, value });
      }
    }
  });
  if (invalidRows.length === 0) return [];
  const configuredList = configuredVoiceParts.map((vp) => vp.label).join(", ");
  const sampleValue = invalidRows[0]?.value ?? "";
  return [
    {
      header: headers[voicePartIndex] ?? "Voice Part",
      message: `Unrecognized voice part "${sampleValue}". Configured voice parts: ${configuredList}.`,
      rows: invalidRows.map((r) => r.rowNumber),
      sourceIndex: voicePartIndex,
    },
  ];
}

export function inspectRosterCsv(
  csv: string,
  performerLabel = "Performer",
  configuredVoiceParts?: readonly ConfiguredVoicePartReference[],
): RosterCsvInspection {
  try {
    const rows = parseRows(csv.replace(/^\uFEFF/, ""));
    const [headerRow, ...remaining] = rows;
    if (!headerRow)
      return { fatalError: "The CSV is empty.", headers: [], rowCount: 0, warnings: [] };
    const headers = headerRow.map((value) => value.trim());
    const normalizedHeaders = headers.map((value) => value.toLowerCase());
    const nameIndex = columnIndex(normalizedHeaders, "Name", performerLabel);
    const sectionLeaderMarker = remaining.findIndex(isSectionLeaderMarkerRow);
    const profileRows =
      sectionLeaderMarker < 0 ? remaining : remaining.slice(0, sectionLeaderMarker);
    const warnings: RosterCsvColumnWarning[] = headers.flatMap((header, sourceIndex) =>
      rosterCsvColumnForHeader(header, performerLabel)
        ? []
        : [
            {
              header: header || `Column ${String(sourceIndex + 1)}`,
              message:
                "This column is not part of the preferred roster format and will be ignored.",
              sourceIndex,
            },
          ],
    );
    const voicePartIndex = columnIndex(normalizedHeaders, "Voice Part", performerLabel);
    if (voicePartIndex >= 0 && configuredVoiceParts && configuredVoiceParts.length > 0) {
      warnings.push(
        ...findInvalidVoicePartWarnings(profileRows, headers, voicePartIndex, configuredVoiceParts),
      );
    }
    if (nameIndex < 0) {
      return {
        fatalError: "The CSV requires a Name column.",
        headers,
        rowCount: profileRows.length,
        warnings,
      };
    }
    try {
      parseRosterCsv(csv, 500, performerLabel, configuredVoiceParts);
    } catch (error: unknown) {
      return {
        fatalError: error instanceof RosterCsvError ? error.message : "The CSV could not be read.",
        headers,
        rowCount: profileRows.length,
        warnings,
      };
    }
    return {
      fatalError: null,
      headers,
      rowCount: profileRows.length,
      warnings,
      samples: profileRows.slice(0, 3),
    };
  } catch (error: unknown) {
    return {
      fatalError: error instanceof RosterCsvError ? error.message : "The CSV could not be read.",
      headers: [],
      rowCount: 0,
      warnings: [],
    };
  }
}

export function mapRosterCsvColumns(csv: string, mappings: readonly CsvColumnMapping[]): string {
  return mapCsvColumns(parseRows(csv.replace(/^\uFEFF/, "")), mappings);
}

function profileRow(profile: RosterCsvProfile): string {
  return [
    profile.displayName,
    getLastName(profile.displayName),
    profile.email,
    profile.phone,
    profile.voicePart,
    profile.globalStatus,
    profile.id ?? "",
  ]
    .map(escapeCsvField)
    .join(",");
}

export function renderRosterCsv(
  profiles: readonly RosterCsvProfile[],
  performerLabel = "Performer",
): string {
  const safePerformerLabel = /^[=+\-@\t\r]|[,\"\r\n]/.test(performerLabel)
    ? escapeCsvField(performerLabel)
    : performerLabel;
  const header = `Name,Last Name,Email,Phone,${safePerformerLabel},Status,ID`;
  const rows = profiles.map(profileRow);
  const leaders = profiles.filter(({ isSectionLeader }) => isSectionLeader).map(profileRow);
  const leaderSectionHeader = ["Section Leaders", "", "", "", "", "", ""]
    .map(escapeCsvField)
    .join(",");
  return leaders.length === 0
    ? [header, ...rows].join("\n")
    : [header, ...rows, "", leaderSectionHeader, header, ...leaders].join("\n");
}
