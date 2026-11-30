import type { CommunicationRecipientSubject } from "@choir/contracts";
import { describe, expect, it } from "vitest";

import { parseDeliverySubject } from "./shared";

describe("parseDeliverySubject", () => {
  const carrierId = "aabbccdd-1234-4abc-8def-001122334455";
  const subjectId = "aabbccdd-1234-4abc-8def-001122334456";
  const storedSubjects: CommunicationRecipientSubject[] = [
    { kind: "profile", profileId: subjectId },
    { kind: "contact", contactId: subjectId },
    { kind: "ticket_purchase", purchaseId: subjectId },
    { kind: "donation", donationId: subjectId },
  ];

  it.each(storedSubjects)("preserves the stored $kind subject over the carrier", (subject) => {
    expect(parseDeliverySubject(JSON.stringify(subject), carrierId)).toEqual(subject);
  });

  it.each([null, undefined, "", "{", '{"kind":"contact","contactId":"invalid"}'])(
    "uses the historical profile carrier when the stored subject is %j",
    (value) => {
      expect(parseDeliverySubject(value, carrierId)).toEqual({
        kind: "profile",
        profileId: carrierId,
      });
    },
  );
});
