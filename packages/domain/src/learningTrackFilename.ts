export interface LearningTrackFileNameRoster {
  readonly sections?: readonly { readonly code: string; readonly name: string }[];
  readonly voiceParts?: readonly { readonly label: string; readonly fullName: string }[];
}

export type LearningTrackFileNameContext =
  LearningTrackFileNameRoster | Readonly<Record<string, string>> | null | undefined;

const MAX_LEARNING_TRACK_FILENAME_LENGTH = 255;
const LEARNING_TRACK_EXTENSION = ".mp3";
const MAX_LEARNING_TRACK_STEM_LENGTH =
  MAX_LEARNING_TRACK_FILENAME_LENGTH - LEARNING_TRACK_EXTENSION.length;

const DEFAULT_PART_NAMES: Readonly<Record<string, string>> = {
  a: "Alto",
  a1: "Alto 1",
  a2: "Alto 2",
  a3: "Alto 3",
  alto: "Alto",
  alto1: "Alto 1",
  alto2: "Alto 2",
  alto3: "Alto 3",
  b: "Bass",
  b1: "Bass 1",
  b2: "Bass 2",
  b3: "Bass 3",
  baritone: "Baritone",
  baritone1: "Baritone 1",
  baritone2: "Baritone 2",
  bass: "Bass",
  bass1: "Bass 1",
  bass2: "Bass 2",
  bass3: "Bass 3",
  "choir mix": "Full mix",
  choirmix: "Full mix",
  "full mix": "Full mix",
  fullmix: "Full mix",
  mezzo: "Mezzo-Soprano",
  mezzosoprano: "Mezzo-Soprano",
  s: "Soprano",
  s1: "Soprano 1",
  s2: "Soprano 2",
  s3: "Soprano 3",
  solo: "Solo",
  soprano: "Soprano",
  soprano1: "Soprano 1",
  soprano2: "Soprano 2",
  soprano3: "Soprano 3",
  t: "Tenor",
  t1: "Tenor 1",
  t2: "Tenor 2",
  t3: "Tenor 3",
  tenor: "Tenor",
  tenor1: "Tenor 1",
  tenor2: "Tenor 2",
  tenor3: "Tenor 3",
  tutti: "Full mix",
};

function isRosterContext(
  context: LearningTrackFileNameContext,
): context is LearningTrackFileNameRoster {
  if (!context || typeof context !== "object") return false;
  return "sections" in context || "voiceParts" in context;
}

function lookupRosterLabel(lower: string, context: LearningTrackFileNameRoster): string | null {
  const section = context.sections?.find(({ code }) => code.trim().toLowerCase() === lower);
  if (section?.name.trim()) return section.name.trim();
  const voicePart = context.voiceParts?.find(({ label }) => label.trim().toLowerCase() === lower);
  const fullName = voicePart?.fullName.trim();
  if (fullName) return fullName;
  return null;
}

function lookupTrackMapLabel(
  trimmed: string,
  lower: string,
  context: Readonly<Record<string, string>>,
): string | null {
  const exact = Object.hasOwn(context, trimmed) ? context[trimmed] : undefined;
  if (typeof exact === "string" && exact.trim().length > 0) {
    return exact.trim();
  }
  for (const [key, value] of Object.entries(context)) {
    if (
      key.trim().toLowerCase() === lower &&
      typeof value === "string" &&
      value.trim().length > 0
    ) {
      return value.trim();
    }
  }
  return null;
}

function lookupDefaultPartName(key: string): string | undefined {
  return Object.hasOwn(DEFAULT_PART_NAMES, key) ? DEFAULT_PART_NAMES[key] : undefined;
}

function lookupDefaultPartLabel(trimmed: string, lower: string): string {
  const normalized = lower.replace(/[\s_-]+/g, "");
  const mapped = lookupDefaultPartName(lower) ?? lookupDefaultPartName(normalized);
  if (mapped !== undefined) return mapped;

  const numbered = /^([a-zA-Z]+)[_\s-]*(\d+)$/.exec(trimmed);
  if (numbered?.[1] && numbered[2]) {
    const mappedPrefix = lookupDefaultPartName(numbered[1].toLowerCase()) ?? numbered[1];
    return `${mappedPrefix} ${numbered[2]}`;
  }
  return trimmed;
}

function resolvePartLabel(partKey: string, context?: LearningTrackFileNameContext): string {
  const trimmed = partKey.trim();
  if (!trimmed) return "";

  const lower = trimmed.toLowerCase();
  if (lower === "tutti") return "Full mix";

  if (isRosterContext(context)) {
    const matched = lookupRosterLabel(lower, context);
    if (matched) return matched;
  } else if (context) {
    const matched = lookupTrackMapLabel(trimmed, lower, context);
    if (matched) return matched;
  }

  return lookupDefaultPartLabel(trimmed, lower);
}

function slugifyTrackSegment(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export function learningTrackFileName(
  title: string,
  partKey: string,
  context?: LearningTrackFileNameContext,
): string {
  const titleSlug = slugifyTrackSegment(title);
  const partSlug = slugifyTrackSegment(resolvePartLabel(partKey, context))
    .slice(0, MAX_LEARNING_TRACK_STEM_LENGTH)
    .replace(/-+$/g, "");

  let stem: string;
  if (titleSlug && partSlug) {
    const maxTitleLength = MAX_LEARNING_TRACK_STEM_LENGTH - partSlug.length - 1;
    if (maxTitleLength > 0) {
      const boundedTitle = titleSlug.slice(0, maxTitleLength).replace(/-+$/g, "");
      stem = boundedTitle ? `${boundedTitle}-${partSlug}` : partSlug;
    } else {
      stem = partSlug;
    }
  } else {
    stem = (titleSlug || partSlug || "learning-track")
      .slice(0, MAX_LEARNING_TRACK_STEM_LENGTH)
      .replace(/-+$/g, "");
  }

  return `${stem || "learning-track"}${LEARNING_TRACK_EXTENSION}`;
}
