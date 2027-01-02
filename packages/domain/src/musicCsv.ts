import { mapCsvColumns, type CsvColumnMapping } from "./csvMapping";
import { CsvRowsError, escapeCsvField, parseCsvRows } from "./csvRows";

export interface MusicCsvPiece {
  readonly arranger: string;
  readonly catalogId: string;
  readonly composer: string;
  readonly copies: number | null;
  readonly durationSeconds: number | null;
  readonly genres: readonly string[];
  readonly id?: string;
  readonly notes: string;
  readonly purchaseDate: string | null;
  readonly sectionBuckets: readonly string[];
  readonly title: string;
  readonly trackFileIds?: Readonly<Record<string, string>>;
}

export interface MusicCsvTrackOrder {
  readonly sections?: readonly { readonly code: string }[];
  readonly voiceParts?: readonly { readonly label: string; readonly sectionCode: string }[];
}

export class MusicCsvError extends Error {
  readonly row: number | null;

  constructor(message: string, row: number | null = null) {
    super(message);
    this.name = "MusicCsvError";
    this.row = row;
  }
}

export const musicCsvHeader =
  "Title,Composer,Arranger,Copies,Catalog ID,Duration,Voicing,Applies To,Genres,Purchase Date,Notes,Practice Tracks,ID";

export const musicCsvColumnOptions = [
  "Title",
  "Composer",
  "Arranger",
  "Copies",
  "Catalog ID",
  "Duration",
  "Voicing",
  "Applies To",
  "Genres",
  "Purchase Date",
  "Notes",
  "ID",
] as const;

function formatDuration(seconds: number | null): string {
  if (seconds === null) return "";
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const remainder = seconds % 60;
  return hours > 0
    ? `${String(hours)}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${String(minutes)}:${String(remainder).padStart(2, "0")}`;
}

function createTrackKeyComparator(
  trackOrder?: MusicCsvTrackOrder,
): (left: string, right: string) => number {
  const sections = trackOrder?.sections ?? [];
  const voiceParts = trackOrder?.voiceParts ?? [];
  const sectionOrder = new Map(sections.map(({ code }, index) => [code, index]));
  const voicePartOrder = new Map(voiceParts.map(({ label }, index) => [label, index]));
  const voicePartByLabel = new Map(voiceParts.map((voicePart) => [voicePart.label, voicePart]));

  function rank(key: string): readonly [number, number, number] {
    if (key.trim().toLowerCase() === "tutti") return [0, 0, 0];
    const sectionIndex = sectionOrder.get(key);
    if (sectionIndex !== undefined) return [1, sectionIndex, 0];
    const voicePart = voicePartByLabel.get(key);
    if (voicePart) {
      return [
        2,
        sectionOrder.get(voicePart.sectionCode) ?? Number.MAX_SAFE_INTEGER,
        voicePartOrder.get(key) ?? Number.MAX_SAFE_INTEGER,
      ];
    }
    return [3, 0, 0];
  }

  return (left: string, right: string): number => {
    const leftRank = rank(left);
    const rightRank = rank(right);
    if (leftRank[0] !== rightRank[0]) return leftRank[0] - rightRank[0];
    if (leftRank[1] !== rightRank[1]) return leftRank[1] - rightRank[1];
    if (leftRank[2] !== rightRank[2]) return leftRank[2] - rightRank[2];
    return leftRank[0] === 0 ? 0 : left.localeCompare(right);
  };
}

function formatPracticeTracks(
  trackFileIds: Readonly<Record<string, string>> | undefined,
  compareKeys: (left: string, right: string) => number,
): string {
  if (!trackFileIds) return "";
  return Object.entries(trackFileIds)
    .filter((entry): entry is [string, string] => entry[1].trim().length > 0)
    .map(([key]) => key)
    .toSorted(compareKeys)
    .map((key) => (key.trim().toLowerCase() === "tutti" ? "Tutti" : key))
    .join(";");
}

export function renderMusicCsv(
  pieces: readonly MusicCsvPiece[],
  trackOrder?: MusicCsvTrackOrder,
): string {
  const compareTrackKeys = createTrackKeyComparator(trackOrder);
  return [
    musicCsvHeader,
    ...pieces.map((piece) =>
      [
        piece.title,
        piece.composer,
        piece.arranger,
        piece.copies,
        piece.catalogId,
        formatDuration(piece.durationSeconds),
        "",
        piece.sectionBuckets.length === 0 ? "All" : piece.sectionBuckets.join(";"),
        piece.genres.join(";"),
        piece.purchaseDate,
        piece.notes,
        formatPracticeTracks(piece.trackFileIds, compareTrackKeys),
        piece.id ?? "",
      ]
        .map(escapeCsvField)
        .join(","),
    ),
  ].join("\n");
}

function parseRows(csv: string): string[][] {
  try {
    return parseCsvRows(csv);
  } catch (error: unknown) {
    if (error instanceof CsvRowsError) {
      throw new MusicCsvError(error.message);
    }
    throw error;
  }
}

function headerIndex(headers: readonly string[], ...names: readonly string[]): number {
  return headers.findIndex((header) => names.includes(header));
}

interface MusicHeaderIndexes {
  readonly appliesTo: number;
  readonly arranger: number;
  readonly catalogId: number;
  readonly composer: number;
  readonly copies: number;
  readonly duration: number;
  readonly genres: number;
  readonly id: number;
  readonly notes: number;
  readonly purchaseDate: number;
  readonly title: number;
  readonly voicing: number;
}

export interface MusicCsvColumnWarning {
  readonly header: string;
  readonly message: string;
  readonly rows?: readonly number[];
  readonly sourceIndex: number;
}

export interface MusicCsvInspection {
  readonly fatalError: string | null;
  readonly headers: readonly string[];
  readonly rowCount: number;
  readonly warnings: readonly MusicCsvColumnWarning[];
}

function musicHeaderIndexes(headers: readonly string[]): MusicHeaderIndexes {
  return {
    appliesTo: headerIndex(headers, "applies to", "sections"),
    arranger: headerIndex(headers, "arranger"),
    catalogId: headerIndex(headers, "catalog id", "catalog", "catalog number", "catalog no"),
    composer: headerIndex(headers, "composer"),
    copies: headerIndex(headers, "copies", "copy count"),
    duration: headerIndex(headers, "duration", "length", "time"),
    genres: headerIndex(headers, "genres", "genre"),
    id: headerIndex(headers, "id", "piece id"),
    notes: headerIndex(headers, "notes", "note"),
    purchaseDate: headerIndex(headers, "purchase date"),
    title: headerIndex(headers, "title"),
    voicing: headerIndex(headers, "voicing"),
  };
}

export function musicCsvColumnForHeader(header: string): string | null {
  const normalized = header.trim().toLowerCase().replace(/\s+/g, " ");
  if (["title"].includes(normalized)) return "Title";
  if (["composer", "composer / arranger", "composer/arranger"].includes(normalized)) {
    return "Composer";
  }
  if (["arranger"].includes(normalized)) return "Arranger";
  if (["copies", "copy count", "approx copies", "approx. copies"].includes(normalized)) {
    return "Copies";
  }
  if (["catalog id", "catalog", "catalog number", "catalog no"].includes(normalized))
    return "Catalog ID";
  if (["id", "piece id"].includes(normalized)) return "ID";
  if (["duration", "length", "time"].includes(normalized)) return "Duration";
  if (["voicing"].includes(normalized)) return "Voicing";
  if (["applies to", "sections"].includes(normalized)) return "Applies To";
  if (["genres", "genre"].includes(normalized)) return "Genres";
  if (["purchase date"].includes(normalized)) return "Purchase Date";
  if (["notes", "note"].includes(normalized)) return "Notes";
  return null;
}

function cell(cells: readonly string[], index: number): string {
  return index < 0 ? "" : (cells[index]?.trim() ?? "");
}

function parseDuration(value: string, row: number): number | null {
  if (!value) return null;
  const parts = value.split(":");
  if (parts.length !== 2 && parts.length !== 3) {
    throw new MusicCsvError("Duration must use minutes:seconds or hours:minutes:seconds.", row);
  }
  if (parts.some((part) => !/^\d+$/.test(part))) {
    throw new MusicCsvError("Duration must contain whole non-negative numbers.", row);
  }
  const values = parts.map(Number);
  if (values.some((part) => !Number.isInteger(part) || part < 0)) {
    throw new MusicCsvError("Duration must contain whole non-negative numbers.", row);
  }
  const hours = values.length === 3 ? (values[0] ?? 0) : 0;
  const minutes = values.length === 3 ? values[1] : values[0];
  const seconds = values.length === 3 ? values[2] : values[1];
  if (minutes === undefined || seconds === undefined || minutes > 59 || seconds > 59) {
    throw new MusicCsvError("Duration minutes and seconds must be below 60.", row);
  }
  const total = hours * 3_600 + minutes * 60 + seconds;
  if (total > 86_400) throw new MusicCsvError("Duration cannot exceed 24 hours.", row);
  return total;
}

function labels(value: string): string[] {
  return [
    ...new Set(
      value
        .split(";")
        .map((label) => label.trim())
        .filter(Boolean),
    ),
  ];
}

function parseCopies(value: string, rowNumber: number): number | null {
  if (value === "") return null;
  if (!/^\d+$/.test(value)) {
    throw new MusicCsvError(
      "Copies must use whole decimal digits from 0 through 1,000,000.",
      rowNumber,
    );
  }
  const copies = Number(value);
  if (!Number.isInteger(copies) || copies < 0 || copies > 1_000_000) {
    throw new MusicCsvError("Copies must be a whole number from 0 through 1,000,000.", rowNumber);
  }
  return copies;
}

function parseApplicability(value: string): string[] {
  return !value || value.toLowerCase() === "all" ? [] : labels(value);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parsePieceId(value: string, rowNumber: number): string | undefined {
  if (!value) return undefined;
  if (!UUID_PATTERN.test(value)) {
    throw new MusicCsvError("ID must be a valid UUID.", rowNumber);
  }
  return value.toLowerCase();
}

function parsePiece(
  cells: readonly string[],
  indexes: MusicHeaderIndexes,
  rowNumber: number,
): MusicCsvPiece | null {
  const title = cell(cells, indexes.title);
  if (!title) return null;
  const purchaseDate = cell(cells, indexes.purchaseDate);
  const id = parsePieceId(cell(cells, indexes.id), rowNumber);
  return {
    arranger: cell(cells, indexes.arranger),
    catalogId: cell(cells, indexes.catalogId),
    composer: cell(cells, indexes.composer),
    copies: parseCopies(cell(cells, indexes.copies), rowNumber),
    durationSeconds: parseDuration(cell(cells, indexes.duration), rowNumber),
    genres: labels(cell(cells, indexes.genres)),
    ...(id ? { id } : {}),
    notes: cell(cells, indexes.notes),
    purchaseDate: purchaseDate === "" ? null : purchaseDate,
    sectionBuckets: parseApplicability(cell(cells, indexes.appliesTo)),
    title,
  };
}

export function parseMusicCsv(csv: string, maximumRows = 500): MusicCsvPiece[] {
  const rows = parseRows(csv.replace(/^\uFEFF/, ""));
  const [headerRow, ...dataRows] = rows;
  if (!headerRow) throw new MusicCsvError("The CSV is empty.");
  const headers = headerRow.map((header) => header.trim().toLowerCase());
  const indexes = musicHeaderIndexes(headers);
  if (indexes.title < 0) throw new MusicCsvError('CSV must contain a "Title" column.');
  const imported: MusicCsvPiece[] = [];
  for (const [index, cells] of dataRows.entries()) {
    const rowNumber = index + 2;
    const piece = parsePiece(cells, indexes, rowNumber);
    if (!piece) continue;
    if (imported.length >= maximumRows) {
      throw new MusicCsvError(`The CSV may contain at most ${String(maximumRows)} music pieces.`);
    }
    imported.push(piece);
  }
  return imported;
}

export interface MusicCsvParseResult {
  readonly errors: readonly { readonly reason: string; readonly row: number }[];
  readonly pieces: readonly { readonly piece: MusicCsvPiece; readonly row: number }[];
}

export function parseMusicCsvWithRows(csv: string, maximumRows = 500): MusicCsvParseResult {
  const rows = parseRows(csv.replace(/^\uFEFF/, ""));
  const [headerRow, ...dataRows] = rows;
  if (!headerRow) throw new MusicCsvError("The CSV is empty.");
  const headers = headerRow.map((header) => header.trim().toLowerCase());
  const indexes = musicHeaderIndexes(headers);
  if (indexes.title < 0) throw new MusicCsvError('CSV must contain a "Title" column.');
  const pieces: { readonly piece: MusicCsvPiece; readonly row: number }[] = [];
  const errors: { readonly reason: string; readonly row: number }[] = [];
  for (const [index, cells] of dataRows.entries()) {
    const rowNumber = index + 2;
    // Skip entirely empty rows (no title and no other data) without error, matching parseMusicCsv's `if (row.some(Boolean))` filtering
    if (cells.every((cell) => !cell.trim())) continue;
    let piece: MusicCsvPiece | null;
    try {
      piece = parsePiece(cells, indexes, rowNumber);
    } catch (error: unknown) {
      if (error instanceof MusicCsvError) {
        errors.push({ reason: error.message, row: error.row ?? rowNumber });
        continue;
      }
      throw error;
    }
    if (!piece) {
      errors.push({ reason: "Title is required.", row: rowNumber });
      continue;
    }
    if (pieces.length >= maximumRows) {
      throw new MusicCsvError(`The CSV may contain at most ${String(maximumRows)} music pieces.`);
    }
    pieces.push({ piece, row: rowNumber });
  }
  return { errors, pieces };
}

function warningMessage(error: unknown): string {
  return error instanceof MusicCsvError
    ? error.message
    : "This column contains unsupported values.";
}

/**
 * Performs a non-mutating preflight so the UI can explain ignored columns and
 * malformed bounded values before asking the server to import the file.
 */
export function inspectMusicCsv(csv: string): MusicCsvInspection {
  try {
    const rows = parseRows(csv.replace(/^\uFEFF/, ""));
    const [headerRow, ...dataRows] = rows;
    if (!headerRow) {
      return { fatalError: "The CSV is empty.", headers: [], rowCount: 0, warnings: [] };
    }
    const headers = headerRow.map((header) => header.trim());
    const normalizedHeaders = headers.map((header) => header.toLowerCase());
    const indexes = musicHeaderIndexes(normalizedHeaders);
    if (indexes.title < 0) {
      return {
        fatalError: 'CSV must contain a "Title" column.',
        headers,
        rowCount: dataRows.length,
        warnings: [],
      };
    }
    const supportedIndexes = new Set(Object.values(indexes).filter((index) => index >= 0));
    const warnings: MusicCsvColumnWarning[] = headers.flatMap((header, index) =>
      supportedIndexes.has(index)
        ? []
        : [
            {
              header: header || `Column ${String(index + 1)}`,
              message: "This column is not part of the preferred music format and will be ignored.",
              sourceIndex: index,
            },
          ],
    );
    const importedRows = dataRows.filter((cells) => cell(cells, indexes.title));
    if (importedRows.length > 500) {
      return {
        fatalError: "The CSV may contain at most 500 music pieces.",
        headers,
        rowCount: dataRows.length,
        warnings,
      };
    }
    const validators: readonly [number, string, (value: string, row: number) => unknown][] = [
      [indexes.copies, "Copies", parseCopies],
      [indexes.duration, "Duration", parseDuration],
      [indexes.id, "ID", parsePieceId],
    ];
    validators.forEach(([columnIndex, fallbackHeader, validate]) => {
      if (columnIndex < 0) return;
      const invalidRows: number[] = [];
      let message = "This column contains unsupported values.";
      dataRows.forEach((cells, rowIndex) => {
        try {
          validate(cell(cells, columnIndex), rowIndex + 2);
        } catch (error: unknown) {
          invalidRows.push(rowIndex + 2);
          if (message === "This column contains unsupported values.") {
            message = warningMessage(error);
          }
        }
      });
      if (invalidRows.length > 0) {
        warnings.push({
          header: headers[columnIndex] ?? fallbackHeader,
          message,
          rows: invalidRows,
          sourceIndex: columnIndex,
        });
      }
    });
    return { fatalError: null, headers, rowCount: dataRows.length, warnings };
  } catch (error: unknown) {
    return {
      fatalError: error instanceof MusicCsvError ? error.message : "The CSV could not be read.",
      headers: [],
      rowCount: 0,
      warnings: [],
    };
  }
}

/** Returns a CSV containing only columns the user chose to keep. */
export function selectMusicCsvColumns(csv: string, excludedHeaders: readonly string[]): string {
  if (excludedHeaders.length === 0) return csv;
  const rows = parseRows(csv.replace(/^\uFEFF/, ""));
  const [headerRow, ...dataRows] = rows;
  if (!headerRow) return csv;
  const excluded = new Set(excludedHeaders.map((header) => header.trim().toLowerCase()));
  const mappings = headerRow.flatMap<CsvColumnMapping>((header, sourceIndex) =>
    excluded.has(header.trim().toLowerCase()) ? [] : [{ sourceIndex, targetHeader: header }],
  );
  return mapCsvColumns([headerRow, ...dataRows], mappings);
}

export function mapMusicCsvColumns(csv: string, mappings: readonly CsvColumnMapping[]): string {
  return mapCsvColumns(parseRows(csv.replace(/^\uFEFF/, "")), mappings);
}
