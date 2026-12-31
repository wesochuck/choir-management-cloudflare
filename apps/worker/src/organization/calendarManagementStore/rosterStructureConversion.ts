import {
  savedSeatingTemplateSchema,
  seatingConfigurationRequestSchema,
  type OrganizationRosterConfiguration,
  type SeatingFormation,
} from "@choir/contracts";
import { z } from "zod";

export interface SeatingReconciliationSummary {
  readonly chartCount: number;
  readonly formationCount: number;
  readonly templateCount: number;
}

/** One explicit settings conversion, inside the caller's transaction; never scheduled work. */
export function convertRosterReferences(
  storage: DurableObjectStorage,
  conversion: ReadonlyMap<string, string>,
  occurredAt: string,
): void {
  const mappings = JSON.stringify(Object.fromEntries(conversion));
  for (const table of ["profiles", "auditions", "prepared_roster_invite_enrollments"]) {
    storage.sql.exec(
      `WITH mapping AS (SELECT key AS oldLabel, value AS newLabel FROM json_each(?))
       UPDATE ${table} SET voice_part = mapping.newLabel, updated_at = ?
       FROM mapping WHERE ${table}.voice_part = mapping.oldLabel`,
      mappings,
      occurredAt,
    );
  }
  // Preserve targeted groups after their subdivisions collapse. Sent/queued delivery snapshots stay intact.
  for (const [table, column, filter] of [
    ["events", "other_event_audience_json", "1 = 1"],
    ["communication_messages", "audience_json", "status = 'Draft'"],
  ] as const) {
    storage.sql.exec(
      `UPDATE ${table} SET ${column} = json_set(${column}, '$.voiceParts', json((
         SELECT json_group_array(DISTINCT COALESCE(mapping.value, part.value))
         FROM json_each(${table}.${column}, '$.voiceParts') part
         LEFT JOIN json_each(?) mapping ON mapping.key = part.value
       ))) WHERE ${filter} AND json_array_length(${column}, '$.voiceParts') > 0`,
      mappings,
    );
  }
  convertSeatingReferences(storage, conversion, occurredAt);
}

function convertSeatingReferences(
  storage: DurableObjectStorage,
  conversion: ReadonlyMap<string, string>,
  occurredAt: string,
): void {
  const stored = storage.sql
    .exec<{ readonly configuration: string; readonly templates: string }>(
      "SELECT seating_configuration_json AS configuration, seating_templates_json AS templates FROM organization_metadata LIMIT 1",
    )
    .one();
  const configuration = seatingConfigurationRequestSchema.parse(
    JSON.parse(stored.configuration) as unknown,
  );
  const templates = z
    .array(savedSeatingTemplateSchema)
    .parse(JSON.parse(stored.templates) as unknown);
  const convertFormation = (formation: SeatingFormation): SeatingFormation =>
    formation.isVoicePartLayout
      ? {
          ...formation,
          isVoicePartLayout: false,
          sectionOrder: [
            ...new Set(formation.sectionOrder.map((label) => conversion.get(label) ?? label)),
          ],
        }
      : formation;
  const mappings = JSON.stringify(Object.fromEntries(conversion));
  for (const formation of configuration.formations) {
    if (!formation.isVoicePartLayout) continue;
    storage.sql.exec(
      `UPDATE seating_charts SET section_suggestions_json = (
         SELECT json_group_object(seat.key, COALESCE(mapping.value, seat.value))
         FROM json_each(seating_charts.section_suggestions_json) seat
         LEFT JOIN json_each(?) mapping ON mapping.key = seat.value
       ), updated_at = ? WHERE formation_id = ?`,
      mappings,
      occurredAt,
      formation.id,
    );
  }
  storage.sql.exec(
    "UPDATE organization_metadata SET seating_configuration_json = ?, seating_templates_json = ?",
    JSON.stringify({
      ...configuration,
      formations: configuration.formations.map(convertFormation),
    }),
    JSON.stringify(
      templates.map((template) => ({
        ...template,
        formation: convertFormation(template.formation),
      })),
    ),
  );
}

function reconcileFormationOrder(
  formation: SeatingFormation,
  sectionValues: readonly string[],
  sectionSet: ReadonlySet<string>,
  partValues: readonly string[],
  partSet: ReadonlySet<string>,
): { readonly changed: boolean; readonly formation: SeatingFormation } {
  const allowed = formation.isVoicePartLayout ? partSet : sectionSet;
  const fallback = formation.isVoicePartLayout ? partValues : sectionValues;
  const retained = [...new Set(formation.sectionOrder.filter((value) => allowed.has(value)))];
  const nextOrder =
    retained.length > 0 ? retained : fallback.length > 0 ? [...fallback] : formation.sectionOrder;
  const changed =
    nextOrder.length !== formation.sectionOrder.length ||
    nextOrder.some((value, index) => value !== formation.sectionOrder[index]);
  return changed
    ? { changed: true, formation: { ...formation, sectionOrder: nextOrder } }
    : { changed: false, formation };
}

/**
 * Keeps seating formations, saved templates, and chart seat suggestions valid after roster
 * sections or parts change. Assigned performers on seating charts are never removed.
 */
export function reconcileSeatingWithRoster(
  storage: DurableObjectStorage,
  roster: OrganizationRosterConfiguration,
  occurredAt: string,
): SeatingReconciliationSummary {
  const sectionValues = roster.sections
    .filter(({ trackOnly }) => !trackOnly)
    .map(({ code }) => code);
  const sectionSet = new Set(sectionValues);
  const partValues = roster.voiceParts
    .filter(({ sectionCode }) => sectionSet.has(sectionCode))
    .map(({ label }) => label);
  const partSet = new Set(partValues);

  const stored = storage.sql
    .exec<{ readonly configuration: string; readonly templates: string }>(
      "SELECT seating_configuration_json AS configuration, seating_templates_json AS templates FROM organization_metadata LIMIT 1",
    )
    .one();
  const parsedConfiguration = seatingConfigurationRequestSchema.safeParse(
    JSON.parse(stored.configuration) as unknown,
  );
  const parsedTemplates = z
    .array(savedSeatingTemplateSchema)
    .safeParse(JSON.parse(stored.templates) as unknown);
  if (!parsedConfiguration.success || !parsedTemplates.success) {
    return { chartCount: 0, formationCount: 0, templateCount: 0 };
  }

  let formationCount = 0;
  const nextFormations = parsedConfiguration.data.formations.map((formation) => {
    const result = reconcileFormationOrder(
      formation,
      sectionValues,
      sectionSet,
      partValues,
      partSet,
    );
    if (result.changed) formationCount += 1;
    return result.formation;
  });

  let templateCount = 0;
  const nextTemplates = parsedTemplates.data.map((template) => {
    const result = reconcileFormationOrder(
      template.formation,
      sectionValues,
      sectionSet,
      partValues,
      partSet,
    );
    if (result.changed) templateCount += 1;
    return result.changed ? { ...template, formation: result.formation } : template;
  });

  if (formationCount > 0 || templateCount > 0) {
    storage.sql.exec(
      "UPDATE organization_metadata SET seating_configuration_json = ?, seating_templates_json = ?, updated_at = ?",
      JSON.stringify({
        defaultFormationId: parsedConfiguration.data.defaultFormationId,
        formations: nextFormations,
      }),
      JSON.stringify(nextTemplates),
      occurredAt,
    );
  }

  let chartCount = 0;
  for (const formation of nextFormations) {
    const allowedJson = JSON.stringify(formation.sectionOrder);
    const affectedCharts = storage.sql
      .exec<{ readonly id: string; readonly sectionSuggestionsJson: string }>(
        `SELECT id, section_suggestions_json AS sectionSuggestionsJson
         FROM seating_charts
         WHERE formation_id = ?
           AND EXISTS (
             SELECT 1 FROM json_each(seating_charts.section_suggestions_json) seat
             WHERE seat.value NOT IN (SELECT value FROM json_each(?))
           )`,
        formation.id,
        allowedJson,
      )
      .toArray();
    for (const chart of affectedCharts) {
      const parsed = z
        .record(z.string(), z.string())
        .safeParse(JSON.parse(chart.sectionSuggestionsJson) as unknown);
      if (!parsed.success) continue;
      const allowedSet = new Set(formation.sectionOrder);
      const nextSuggestions = Object.fromEntries(
        Object.entries(parsed.data).filter(([, value]) => allowedSet.has(value)),
      );
      storage.sql.exec(
        "UPDATE seating_charts SET section_suggestions_json = ?, updated_at = ? WHERE id = ?",
        JSON.stringify(nextSuggestions),
        occurredAt,
        chart.id,
      );
      chartCount += 1;
    }
  }

  return { chartCount, formationCount, templateCount };
}
