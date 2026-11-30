import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TicketLookupHeader } from "./TicketLookupPanel";

describe("TicketLookupHeader", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("expands on demand, submits the email lookup, and shows a generic confirmation", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          accepted: true,
          requestId: "11111111-1111-4111-8111-111111111111",
        }),
        {
          headers: { "content-type": "application/json" },
          status: 200,
        },
      ),
    );

    render(<TicketLookupHeader heading="Tickets" />);
    expect(screen.queryByLabelText("Email address")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Already bought tickets? Find my tickets" }),
    );
    const input = screen.getByLabelText("Email address");
    fireEvent.change(input, { target: { value: "pat@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send my ticket links" }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/Check your inbox/i);
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/public/tickets/lookup",
      expect.objectContaining({
        body: JSON.stringify({ email: "pat@example.com" }),
        method: "POST",
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(/pat@example\.com/);
  });

  it("shows a rate-limit error message when lookup returns 429", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          code: "public_rate_limit_exceeded",
          message: "Too many ticket lookup requests.",
          requestId: "22222222-2222-4222-8222-222222222222",
        }),
        { headers: { "content-type": "application/json" }, status: 429 },
      ),
    );

    render(<TicketLookupHeader heading="Tickets" />);
    fireEvent.click(
      screen.getByRole("button", { name: "Already bought tickets? Find my tickets" }),
    );
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "pat@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send my ticket links" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/Too many ticket lookup requests/i);
    });
  });
});
