import { normalizeOrganizationTerminology } from "../organizationTerminologyUtils";

export interface HelpTerminologyInput {
  readonly performerLabel: string;
  readonly rosterStructure?: "sections_only" | "sections_with_parts";
}

export function interpolateHelpText(text: string, input: HelpTerminologyInput): string {
  const terms = normalizeOrganizationTerminology(input.performerLabel, input.rosterStructure);
  const performerLower = terms.performerLabel.toLowerCase();
  const performerPluralLower = terms.performerLabelPlural.toLowerCase();
  const partLower = terms.partLabel.toLowerCase();
  const partPluralLower = terms.partLabelPlural.toLowerCase();

  return text
    .replaceAll("{Performer}", terms.performerLabel)
    .replaceAll("{Performers}", terms.performerLabelPlural)
    .replaceAll("{performer}", performerLower)
    .replaceAll("{performers}", performerPluralLower)
    .replaceAll("{Part}", terms.partLabel)
    .replaceAll("{Parts}", terms.partLabelPlural)
    .replaceAll("{part}", partLower)
    .replaceAll("{parts}", partPluralLower);
}
