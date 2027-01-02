import type { OrganizationAuthStatusResponse } from "@choir/contracts";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as organizationApi from "../api/organization";
import { renderWithQueryClient } from "../shared/queryTestUtils";
import { OrganizationAccess } from "./OrganizationAccess";

vi.mock("../api/organization", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationAuthStatus: vi.fn(),
    setOrganizationMfaPolicy: vi.fn(),
    verifyOrganizationMfa: vi.fn(),
  };
});

const ORGANIZATION_ID = "11111111-1111-4111-8111-111111111111";

function authStatus(
  overrides: Partial<OrganizationAuthStatusResponse> = {},
): OrganizationAuthStatusResponse {
  return {
    mfaRequired: true,
    mfaSatisfied: false,
    mfaSatisfiedBy: null,
    mfaVerifiedUntil: null,
    organizationId: ORGANIZATION_ID,
    profileLinked: true,
    requestId: "req-1",
    role: "owner",
    twoFactorEnabled: true,
    twoFactorVerified: true,
    ...overrides,
  };
}

describe("OrganizationAccess MFA state synchronization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sets mfaSatisfied and mfaSatisfiedBy after verifyAccess succeeds", async () => {
    const user = userEvent.setup();
    const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
    vi.mocked(organizationApi.getOrganizationAuthStatus)
      .mockResolvedValueOnce(authStatus())
      .mockResolvedValueOnce(
        authStatus({
          mfaSatisfied: true,
          mfaSatisfiedBy: "totp",
          mfaVerifiedUntil: expiresAt,
        }),
      );
    vi.mocked(organizationApi.verifyOrganizationMfa).mockResolvedValue({
      expiresAt,
      organizationId: ORGANIZATION_ID,
      requestId: "req-verify",
      status: "verified",
    });

    renderWithQueryClient(<OrganizationAccess />);

    const codeInput = await screen.findByLabelText("6-digit Organization code");
    const stopButton = screen.getByRole("button", { name: "Stop requiring MFA" });
    expect(stopButton).toBeDisabled();

    await user.type(codeInput, "123456");
    await user.click(screen.getByRole("button", { name: "Verify Organization access" }));

    await waitFor(() => {
      expect(
        screen.getByText("Organization MFA verified for this browser session."),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: "Verify Organization access" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop requiring MFA" })).toBeEnabled();
  });

  it("syncs mfaSatisfied and invalidates authoritative status when changing MFA policy", async () => {
    const user = userEvent.setup();
    vi.mocked(organizationApi.getOrganizationAuthStatus)
      .mockResolvedValueOnce(
        authStatus({
          mfaRequired: false,
          mfaSatisfied: true,
          mfaSatisfiedBy: null,
          mfaVerifiedUntil: null,
        }),
      )
      .mockResolvedValueOnce(
        authStatus({
          mfaRequired: true,
          mfaSatisfied: false,
          mfaSatisfiedBy: null,
          mfaVerifiedUntil: null,
        }),
      );
    vi.mocked(organizationApi.setOrganizationMfaPolicy).mockResolvedValue({
      mfaRequired: true,
      organizationId: ORGANIZATION_ID,
      requestId: "req-policy",
    });

    renderWithQueryClient(<OrganizationAccess />);

    const requireButton = await screen.findByRole("button", {
      name: "Require MFA for this Organization",
    });
    await user.click(requireButton);

    await waitFor(() => {
      expect(
        screen.getByText("Verify Organization MFA before changing an active policy."),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Verify Organization access" })).toBeInTheDocument();
    expect(organizationApi.getOrganizationAuthStatus).toHaveBeenCalledTimes(2);
  });
});
