import { getSystemCommunicationTemplateByKey, systemCommunicationTemplateIds } from "@choir/domain";
import { describe, expect, it } from "vitest";

import { createFreshContactContext } from "./contactTestkit";
import {
  readSystemCommunicationTemplate,
  readSystemCommunicationTemplateById,
} from "./systemCommunicationTemplates";

describe("systemCommunicationTemplates storage reader", () => {
  it("returns the customized stored row when present", () => {
    const { storage } = createFreshContactContext();
    const id = systemCommunicationTemplateIds.ticketConfirmation;
    storage.sql.exec(
      `INSERT INTO communication_templates
        (id, title, channel, subject, content_markdown, is_system, created_at, updated_at)
       VALUES (?, ?, 'Email', ?, ?, 1, ?, ?)`,
      id,
      "Custom title",
      "Custom subject",
      "Custom body",
      "2026-01-01T00:00:00.000Z",
      "2026-01-02T00:00:00.000Z",
    );

    const result = readSystemCommunicationTemplate(storage, "ticketConfirmation", {
      channel: "Email",
    });

    expect(result).toEqual({
      channel: "Email",
      contentMarkdown: "Custom body",
      id,
      key: "ticketConfirmation",
      subject: "Custom subject",
      title: "Custom title",
    });
  });

  it("falls back to the domain registry default when missing or filtered out", () => {
    const { storage } = createFreshContactContext();
    const expected = getSystemCommunicationTemplateByKey("donationThankYou");

    expect(readSystemCommunicationTemplate(storage, "donationThankYou")).toBe(expected);

    const ticketId = systemCommunicationTemplateIds.ticketConfirmation;
    storage.sql.exec(
      `INSERT INTO communication_templates
        (id, title, channel, subject, content_markdown, is_system, created_at, updated_at)
       VALUES (?, 'Custom', 'Email', 'Non-system', 'Body', 0, ?, ?)`,
      ticketId,
      "2026-01-01T00:00:00.000Z",
      "2026-01-02T00:00:00.000Z",
    );

    const defaultTicket = getSystemCommunicationTemplateByKey("ticketConfirmation");
    expect(readSystemCommunicationTemplate(storage, "ticketConfirmation")).toBe(defaultTicket);
    expect(
      readSystemCommunicationTemplate(storage, "ticketConfirmation", { requireSystem: false })
        .subject,
    ).toBe("Non-system");
    expect(
      readSystemCommunicationTemplateById(storage, ticketId, {
        channel: "SMS",
        requireSystem: false,
      }),
    ).toBe(defaultTicket);
  });

  it("returns null for unknown template ids", () => {
    const { storage } = createFreshContactContext();
    expect(readSystemCommunicationTemplateById(storage, "not-a-template-id")).toBeNull();
  });
});
