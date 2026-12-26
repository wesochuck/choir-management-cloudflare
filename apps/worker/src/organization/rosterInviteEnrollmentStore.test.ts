import { describe, expect, it } from "vitest";

import {
  createFreshContactContext,
  DEFAULT_CONTACT_TEST_ORG_ID as ORG_ID,
  uuidFor,
} from "./contactTestkit";
import {
  commitRosterInviteEnrollmentInStore,
  prepareRosterInviteEnrollmentInStore,
} from "./rosterInviteEnrollmentStore";

function toDurableObjectStorage(
  contactStorage: ReturnType<typeof createFreshContactContext>["storage"],
): DurableObjectStorage {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only structural adapter for sql/transactionSync.
  return contactStorage as unknown as DurableObjectStorage;
}

describe("rosterInviteEnrollmentStore (real migrated SQLite)", () => {
  it("R1 #2: rejects cross-user enrollmentId replay in prepare and commit", () => {
    const { storage } = createFreshContactContext(ORG_ID);
    const doStorage = toDurableObjectStorage(storage);
    const enrollmentId = uuidFor(1);
    const profileIdA = uuidFor(2);
    const profileIdB = uuidFor(3);

    const prepared = prepareRosterInviteEnrollmentInStore(doStorage, {
      actorUserId: "user-a",
      displayName: "Alice Singer",
      enrollmentId,
      organizationId: ORG_ID,
      phone: "555-0100",
      profileId: profileIdA,
      profileMode: "new",
      requestId: uuidFor(4),
      showInDirectory: true,
      userId: "user-a",
      voicePart: "Soprano 1",
    });
    expect(prepared).toEqual({ ok: true, profileId: profileIdA });

    const crossUserPrepare = prepareRosterInviteEnrollmentInStore(doStorage, {
      actorUserId: "user-b",
      displayName: "Bob Attacker",
      enrollmentId,
      organizationId: ORG_ID,
      phone: "555-0200",
      profileId: profileIdB,
      profileMode: "new",
      requestId: uuidFor(5),
      showInDirectory: false,
      userId: "user-b",
      voicePart: "Bass 1",
    });
    expect(crossUserPrepare).toEqual({
      code: "enrollment_user_conflict",
      ok: false,
      profileId: profileIdA,
    });

    const crossUserCommit = commitRosterInviteEnrollmentInStore(doStorage, {
      actorUserId: "user-b",
      enrollmentId,
      organizationId: ORG_ID,
      requestId: uuidFor(6),
    });
    expect(crossUserCommit).toEqual({
      code: "enrollment_user_conflict",
      ok: false,
    });
  });

  it("R2 #5: commits enrollment when phone is blank without violating NOT NULL on profiles.phone", () => {
    const { db, storage } = createFreshContactContext(ORG_ID);
    const doStorage = toDurableObjectStorage(storage);
    const enrollmentId = uuidFor(10);
    const profileId = uuidFor(11);

    const prepared = prepareRosterInviteEnrollmentInStore(doStorage, {
      actorUserId: "user-a",
      displayName: "No Phone Singer",
      enrollmentId,
      organizationId: ORG_ID,
      phone: "",
      profileId,
      profileMode: "new",
      requestId: uuidFor(12),
      showInDirectory: false,
      userId: "user-a",
      voicePart: "Alto 1",
    });
    expect(prepared).toEqual({ ok: true, profileId });

    const committed = commitRosterInviteEnrollmentInStore(doStorage, {
      actorUserId: "user-a",
      enrollmentId,
      organizationId: ORG_ID,
      requestId: uuidFor(13),
    });
    expect(committed).toEqual({ ok: true, profileId });

    const profileRow = db
      .prepare("SELECT display_name AS displayName, phone FROM profiles WHERE id = ?")
      .get(profileId);
    expect(profileRow).toEqual({ displayName: "No Phone Singer", phone: "" });
  });
});
