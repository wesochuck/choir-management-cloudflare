// FULL-STACK suite (reaches the real local Worker/D1).
//
// Email-code sign-in and session restoration against Better Auth with no
// `page.route(...)` mocks. Seeding goes through the local-only
// POST /api/local/fullstack-bootstrap seam (404 outside APP_ENV=local); the
// one-time code travels through PLATFORM_EMAIL_MODE=capture and is read back
// through the local-only GET /api/local/fullstack-otp seam, so no real email
// is sent. Mocked sign-in-state coverage lives in auth.session.spec.ts.
import { expect, test } from "@playwright/test";
import {
  currentAuthSessionSchema,
  organizationAuthStatusResponseSchema,
  publishedOrganizationProjectionSchema,
} from "@choir/contracts";
import {
  bootstrapFullstack,
  FULLSTACK_APP_ORIGIN,
  signInWithFullstackOtp,
} from "./fixtures/fullstack";

test("signs in with a real one-time code and restores the session", async ({
  page,
  request,
}, testInfo) => {
  // Bootstrap resets sessions and verification codes: concurrent browser projects
  // and repeated runs must never share an identity.
  const email = `fullstack.auth-otp-${testInfo.project.name}-${String(testInfo.repeatEachIndex)}@example.test`;
  const seed = await bootstrapFullstack(request, email);
  expect(seed.email).toBe(email);

  await signInWithFullstackOtp(page, request, email);

  // The live auth-status contract proves the session belongs to the seeded
  // tenant with an administrator role. A Worker regression that drops the
  // role, renames a field, or binds the wrong Organization fails here.
  // page.request shares the signed-in browser cookies; the standalone
  // request fixture does not.
  const authStatus = await page.request.get(`${FULLSTACK_APP_ORIGIN}/api/organization/auth-status`);
  expect(authStatus.ok()).toBe(true);
  const statusBody = organizationAuthStatusResponseSchema.parse(await authStatus.json());
  expect(statusBody).toMatchObject({
    mfaRequired: false,
    organizationId: "organization-fullstack",
    role: "administrator",
  });

  const session = await page.request.get(`${FULLSTACK_APP_ORIGIN}/api/auth/get-session`);
  expect(session.ok()).toBe(true);
  const sessionBody = currentAuthSessionSchema.parse(await session.json());
  expect(sessionBody?.user.email).toBe(email);

  // Session restoration: a full reload must keep the workspace, not bounce
  // back to the sign-in wall.
  await page.reload();
  await expect(page).toHaveURL(/\/admin\/?$/);
  await expect(page.getByRole("heading", { name: "Sign in to Choir Management." })).toHaveCount(0);

  const signOutButton = page
    .getByRole("banner")
    .getByRole("button", { name: "Sign out", exact: true });
  const accountMenuButton = page
    .getByRole("banner")
    .getByRole("button", { name: "Account and preferences", exact: true });
  await expect(signOutButton.or(accountMenuButton)).toBeVisible();
  if (await signOutButton.isVisible()) {
    await signOutButton.click();
  } else {
    await accountMenuButton.click();
    await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  }
  await expect(page).toHaveURL(`${FULLSTACK_APP_ORIGIN}/`);
  // A published Organization site has its own public navigation. Sign-out
  // must expose sign-in on either homepage without depending on product-shell markup.
  const projectionResponse = await page.request.get(
    `${FULLSTACK_APP_ORIGIN}/api/public/projection`,
  );
  expect([200, 404]).toContain(projectionResponse.status());
  const projection =
    projectionResponse.status() === 200
      ? publishedOrganizationProjectionSchema.parse(await projectionResponse.json())
      : null;
  const loginLabel = projection
    ? `${projection.payload.performerLabel ?? "Performer"} login`
    : "Sign in";
  await expect(
    page.getByRole("banner").getByRole("link", { name: loginLabel, exact: true }),
  ).toBeVisible();

  const afterSignOut = await page.request.get(`${FULLSTACK_APP_ORIGIN}/api/auth/get-session`);
  expect(afterSignOut.ok()).toBe(true);
  expect(currentAuthSessionSchema.parse(await afterSignOut.json())).toBeNull();
});
