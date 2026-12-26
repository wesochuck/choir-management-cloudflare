import { describe, expect, it } from "vitest";

import { checkoutReminderTemplates } from "./checkoutReminderTemplates";
import { donationThankYouTemplate } from "./donationThankYou";
import {
  getSystemCommunicationTemplateByKey,
  getSystemCommunicationTemplateDefault,
  isSystemCommunicationTemplateId,
  systemCommunicationTemplateDefaults,
  systemCommunicationTemplateHref,
  systemCommunicationTemplateIds,
  systemCommunicationTemplateRegistry,
} from "./systemCommunicationTemplates";

describe("systemCommunicationTemplates", () => {
  it("gives every system template a unique id matching its registry key", () => {
    const entries = Object.values(systemCommunicationTemplateRegistry);
    const ids = new Set<string>();

    expect(systemCommunicationTemplateDefaults).toHaveLength(
      Object.keys(systemCommunicationTemplateIds).length,
    );
    for (const template of entries) {
      expect(template.id).toBe(systemCommunicationTemplateIds[template.key]);
      expect(ids.has(template.id)).toBe(false);
      ids.add(template.id);
      expect(getSystemCommunicationTemplateByKey(template.key)).toBe(template);
      expect(getSystemCommunicationTemplateDefault(template.id)).toBe(template);
      expect(isSystemCommunicationTemplateId(template.id)).toBe(true);
    }
  });

  it("reuses checkout reminder and donation thank-you definitions as single sources", () => {
    for (const reminder of checkoutReminderTemplates) {
      const entry = getSystemCommunicationTemplateDefault(reminder.id);
      expect(entry?.subject).toBe(reminder.subject);
      expect(entry?.contentMarkdown).toBe(reminder.contentMarkdown);
      expect(entry?.title).toBe(reminder.title);
    }
    const thankYou = getSystemCommunicationTemplateDefault(donationThankYouTemplate.id);
    expect(thankYou?.subject).toBe(donationThankYouTemplate.subject);
    expect(thankYou?.contentMarkdown).toBe(donationThankYouTemplate.contentMarkdown);
    expect(thankYou?.title).toBe(donationThankYouTemplate.title);
  });

  it("returns null for unknown template ids and builds deep links", () => {
    expect(
      getSystemCommunicationTemplateDefault("00000000-0000-0000-0000-000000000000"),
    ).toBeNull();
    expect(isSystemCommunicationTemplateId("00000000-0000-0000-0000-000000000000")).toBe(false);
    expect(systemCommunicationTemplateHref("attendanceReport")).toBe(
      `/admin/communications?tab=templates&templateId=${systemCommunicationTemplateIds.attendanceReport}`,
    );
  });
});
