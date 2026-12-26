import { ORGANIZATION_LOGO_RENDER_TOKEN } from "@choir/domain";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  configuredPlatformEmailSender,
  deliverOrganizationCommunication,
  renderCommunicationMarkdown,
  renderCommunicationText,
} from "./provider";

const delivery = {
  channel: "email" as const,
  contentMarkdown: "Hello <Singer>",
  deliveryId: "00000000-0000-4000-8000-000000000001",
  destination: "singer@example.test",
  messageId: "00000000-0000-4000-8000-000000000002",
  recipientName: "Singer Name",
  subject: "Rehearsal",
  unsubscribeUrl: "https://alpha.staging.example.com/unsubscribe?token=signed-value",
};

function platformEmailBinding() {
  return {
    send: vi.fn().mockResolvedValue({ messageId: "cloudflare-email-id" }),
  };
}

describe("Organization communication provider", () => {
  it("reports the effective configured email sender without exposing provider credentials", () => {
    expect(
      configuredPlatformEmailSender({
        PLATFORM_EMAIL_FROM: " communications@mail.staging.example.com ",
      }),
    ).toEqual({
      fromEmail: "communications@mail.staging.example.com",
      fromName: "Choir Management",
    });
    expect(configuredPlatformEmailSender({})).toEqual({ fromEmail: null, fromName: null });
  });

  it("sends Organization email through the Cloudflare binding with the signed unsubscribe link", async () => {
    const email = platformEmailBinding();
    const result = await deliverOrganizationCommunication(
      {
        EXTERNAL_EFFECTS_MODE: "sandbox",
        PLATFORM_EMAIL: email,
        PLATFORM_EMAIL_ALLOWED_RECIPIENTS: " singer@example.test ,other@example.test",
        PLATFORM_EMAIL_FROM: "communications@mail.staging.example.com",
        PLATFORM_EMAIL_MODE: "sandbox",
      },
      delivery,
    );

    expect(result).toEqual({
      failureDetail: "",
      providerMessageId: "cloudflare-email-id",
      status: "sent",
    });
    expect(email.send).toHaveBeenCalledOnce();
    const sent = email.send.mock.calls[0]?.[0];
    expect(sent).toMatchObject({
      from: { email: "communications@mail.staging.example.com", name: "Choir Management" },
      headers: {
        "X-Entity-Ref-ID": delivery.deliveryId,
      },
      subject: "Rehearsal",
      text: expect.stringContaining(delivery.unsubscribeUrl),
      to: "singer@example.test",
    });
    expect(sent?.html).toContain("Hello &lt;Singer&gt;");
    expect(sent?.html).toContain(delivery.unsubscribeUrl);
    expect(sent?.html).toContain("<!doctype html>");
    expect(sent?.html).toContain('role="presentation"');
    expect(sent?.html).toContain("<!--[if mso]>");
    expect(sent?.html).toContain(">Rehearsal</h1>");
  });

  it("explains ticket-service delivery without rendering a marketing unsubscribe CTA", async () => {
    const email = platformEmailBinding();
    const explanation =
      "You are receiving this message because you have a valid ticket for this performance.";
    await deliverOrganizationCommunication(
      {
        EXTERNAL_EFFECTS_MODE: "sandbox",
        PLATFORM_EMAIL: email,
        PLATFORM_EMAIL_ALLOWED_RECIPIENTS: "singer@example.test",
        PLATFORM_EMAIL_FROM: "communications@mail.staging.example.com",
        PLATFORM_EMAIL_MODE: "sandbox",
      },
      { ...delivery, ticketServiceNotice: true, unsubscribeUrl: null },
    );

    const sent = email.send.mock.calls[0]?.[0];
    expect(sent?.text).toContain(explanation);
    expect(sent?.html).toContain(explanation);
    expect(sent?.text).not.toContain("Unsubscribe");
    expect(sent?.html).not.toContain("Unsubscribe");
    expect(sent?.html).not.toContain("unsubscribe?");
  });

  it("renders Organization physical address in email HTML and text footers for CAN-SPAM compliance", async () => {
    const email = platformEmailBinding();
    const addressDelivery = {
      ...delivery,
      physicalAddress: "123 Harmony Way\nSuite 400\nSeattle, WA 98101",
    };
    const result = await deliverOrganizationCommunication(
      {
        EXTERNAL_EFFECTS_MODE: "sandbox",
        PLATFORM_EMAIL: email,
        PLATFORM_EMAIL_ALLOWED_RECIPIENTS: "singer@example.test",
        PLATFORM_EMAIL_FROM: "communications@mail.staging.example.com",
        PLATFORM_EMAIL_MODE: "sandbox",
      },
      addressDelivery,
    );

    expect(result.status).toBe("sent");
    const sent = email.send.mock.calls[0]?.[0];
    expect(sent?.text).toContain("123 Harmony Way\nSuite 400\nSeattle, WA 98101");
    expect(sent?.html).toContain("123 Harmony Way<br/>Suite 400<br/>Seattle, WA 98101");
  });

  it("suppresses a sandbox email recipient that is not allowlisted without calling the binding", async () => {
    const email = platformEmailBinding();
    const result = await deliverOrganizationCommunication(
      {
        EXTERNAL_EFFECTS_MODE: "sandbox",
        PLATFORM_EMAIL: email,
        PLATFORM_EMAIL_ALLOWED_RECIPIENTS: "other@example.test",
        PLATFORM_EMAIL_FROM: "communications@mail.staging.example.com",
        PLATFORM_EMAIL_MODE: "sandbox",
      },
      delivery,
    );

    expect(result.status).toBe("suppressed");
    expect(email.send).not.toHaveBeenCalled();
  });

  it("sends to any recipient when no allowlist is configured", async () => {
    const email = platformEmailBinding();
    const result = await deliverOrganizationCommunication(
      {
        EXTERNAL_EFFECTS_MODE: "sandbox",
        PLATFORM_EMAIL: email,
        PLATFORM_EMAIL_FROM: "communications@mail.staging.example.com",
        PLATFORM_EMAIL_MODE: "sandbox",
      },
      delivery,
    );

    expect(result.status).toBe("sent");
    expect(email.send).toHaveBeenCalledOnce();
    expect(email.send.mock.calls[0]?.[0]).toMatchObject({ to: "singer@example.test" });
  });

  it("suppresses a sandbox SMS recipient that is not explicitly allowlisted", async () => {
    const fetcher = vi.fn<(input: string, request: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(Response.json({ messageId: 123 }, { status: 201 })),
    );
    const result = await deliverOrganizationCommunication(
      {
        BREVO_API_KEY: "sandbox-key",
        BREVO_SMS_ALLOWED_RECIPIENTS: "+15550000002",
        BREVO_SMS_SENDER: "MusicSite",
        EXTERNAL_EFFECTS_MODE: "sandbox",
      },
      {
        ...delivery,
        channel: "sms",
        destination: "+15550000001",
        unsubscribeUrl: null,
      },
      fetcher,
    );

    expect(result.status).toBe("suppressed");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("uses the transactional SMS endpoint only for an allowlisted sandbox recipient", async () => {
    const fetcher = vi.fn<(input: string, request: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(Response.json({ messageId: 123 }, { status: 201 })),
    );
    const result = await deliverOrganizationCommunication(
      {
        BREVO_API_KEY: "sandbox-key",
        BREVO_SMS_ALLOWED_RECIPIENTS: "+15550000001",
        BREVO_SMS_SENDER: "MusicSite",
        EXTERNAL_EFFECTS_MODE: "sandbox",
      },
      {
        ...delivery,
        channel: "sms",
        destination: "+15550000001",
        unsubscribeUrl: null,
      },
      fetcher,
    );

    expect(result.providerMessageId).toBe("123");
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://api.brevo.com/v3/transactionalSMS/send");
  });

  it("fails closed without exposing rejected SMS provider response bodies", async () => {
    const fetcher = vi.fn<(input: string, request: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(new Response("credential details", { status: 401 })),
    );
    const smsDelivery = {
      ...delivery,
      channel: "sms" as const,
      destination: "+15550000001",
      unsubscribeUrl: null,
    };
    await expect(
      deliverOrganizationCommunication(
        {
          BREVO_API_KEY: "sandbox-key",
          BREVO_SMS_ALLOWED_RECIPIENTS: "+15550000001",
          BREVO_SMS_SENDER: "MusicSite",
          EXTERNAL_EFFECTS_MODE: "sandbox",
        },
        smsDelivery,
        fetcher,
      ),
    ).rejects.toThrow("provider rejected its credentials");
    await expect(
      deliverOrganizationCommunication(
        {
          BREVO_API_KEY: "sandbox-key",
          BREVO_SMS_ALLOWED_RECIPIENTS: "+15550000001",
          BREVO_SMS_SENDER: "MusicSite",
          EXTERNAL_EFFECTS_MODE: "sandbox",
        },
        smsDelivery,
        fetcher,
      ),
    ).rejects.not.toThrow("credential details");
  });

  it("prevents markdown link URLs from injecting HTML attributes into emails", () => {
    // The whole markdown is HTML-escaped before the link regex runs, so a
    // quoted URL cannot break out of the href attribute: escaping makes the
    // URL fail parsing, and it degrades to plain escaped text.
    const rendered = renderCommunicationMarkdown('[click](https://example.com" onclick="x=1)');
    expect(rendered).not.toContain('onclick="');
    expect(rendered).toBe("<p>click</p>");
    // Normal links still render with the single-escaped href.
    const normal = renderCommunicationMarkdown("[docs](https://example.com?a=1&b=2)");
    expect(normal).toContain('href="https://example.com?a=1&amp;b=2"');
    expect(normal).toContain(">docs</a>");
    const underscored = renderCommunicationMarkdown(
      "Read [the event details](https://example.com/event_details?id=1_2).",
    );
    expect(underscored).toContain('href="https://example.com/event_details?id=1_2"');
    expect(underscored).toContain(">the event details</a>");
  });

  it("turns standalone links into prominent table-based actions", () => {
    const rendered = renderCommunicationMarkdown(
      "Please review the details.\n\n[Open your tickets](https://example.com/tickets?id=1&order=2)",
    );

    expect(rendered).toContain('role="presentation"');
    expect(rendered).toContain('bgcolor="#1b4d3e"');
    expect(rendered).toContain(">Open your tickets</a>");
    expect(rendered).toContain('href="https://example.com/tickets?id=1&amp;order=2"');
  });

  it("places (No login required.) on the right side of standalone action buttons", () => {
    const rendered = renderCommunicationMarkdown(
      "[Open RSVP page](https://example.com/rsvp?token=abc) (No login required.)\n\n[Handbook](https://example.com/handbook) has been updated.",
    );

    expect(rendered).toMatch(
      /<td bgcolor="#1b4d3e"[\s\S]*?>Open RSVP page<\/a>\s*<\/td>\s*<td [^>]*>\(No login required\.\)<\/td>/,
    );
    expect(rendered).toContain(
      '<p style="color:#30343b;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;margin:0 0 12px;"><a href="https://example.com/handbook" style="color:#1b4d3e;font-weight:700;text-decoration:underline;">Handbook</a> has been updated.</p>',
    );

    const text = renderCommunicationText(
      "[Open RSVP page](https://example.com/rsvp?token=abc) (No login required.)",
    );
    expect(text).toBe("Open RSVP page: https://example.com/rsvp?token=abc (No login required.)");
  });

  it("renders blockquotes as styled callouts in HTML", () => {
    const rendered = renderCommunicationMarkdown(
      "**Note**\n> First line of note\n> Second line of note",
    );

    expect(rendered).toContain('role="presentation"');
    expect(rendered).toContain('bgcolor="#edf5f1"');
    expect(rendered).toContain("First line of note");
    expect(rendered).toContain("Second line of note");
  });

  it("removes Markdown decoration while preserving destinations in plain text", () => {
    expect(
      renderCommunicationText(
        "## Order confirmed\n\n- **Total:** $20\n\n> Travel conflict\n\n[Open tickets](https://example.com/tickets)",
      ),
    ).toBe(
      "Order confirmed\n\n- Total: $20\n\nTravel conflict\n\nOpen tickets: https://example.com/tickets",
    );
  });

  it("handles backslash-escaped markdown characters without leaking backslashes into rendered HTML or text", () => {
    const input =
      "Hello \\[VIP\\] \\*not italic\\* \\_not underlined\\_ `\\`not code\\`` and email: leachrobing@gmail\\.com";
    const html = renderCommunicationMarkdown(input);
    expect(html).toContain("[VIP]");
    expect(html).toContain("*not italic*");
    expect(html).toContain("_not underlined_");
    expect(html).toContain("leachrobing@gmail.com");
    expect(html).not.toContain("<em>not italic</em>");
    expect(html).not.toContain("<em>not underlined</em>");
    expect(html).not.toContain("\\[");
    expect(html).not.toContain("\\*");
    expect(html).not.toContain("\\_");
    expect(html).not.toContain("\\.");

    const text = renderCommunicationText(input);
    expect(text).toContain("[VIP]");
    expect(text).toContain("*not italic*");
    expect(text).toContain("_not underlined_");
    expect(text).toContain("leachrobing@gmail.com");
    expect(text).not.toContain("\\[");
    expect(text).not.toContain("\\*");
    expect(text).not.toContain("\\_");
    expect(text).not.toContain("\\.");
  });

  it("preserves base64url underscores in sent HTML and plain-text link and code spans", async () => {
    const email = platformEmailBinding();
    const signedUrl = "https://example.com/tickets?token=header_part_middle_tail";
    const credential = "ticket_part_middle_tail";

    await deliverOrganizationCommunication(
      {
        EXTERNAL_EFFECTS_MODE: "sandbox",
        PLATFORM_EMAIL: email,
        PLATFORM_EMAIL_FROM: "communications@mail.staging.example.com",
        PLATFORM_EMAIL_MODE: "sandbox",
      },
      {
        ...delivery,
        contentMarkdown: `[Open tickets](${signedUrl})\n\n\`${credential}\``,
        unsubscribeUrl: "https://example.com/unsubscribe?token=unsubscribe_part_tail",
      },
    );

    const sent = email.send.mock.calls[0]?.[0];
    expect(sent?.text).toContain(`Open tickets: ${signedUrl}`);
    expect(sent?.text).toContain(credential);
    expect(sent?.text).toContain("token=unsubscribe_part_tail");
    expect(sent?.html).toContain(
      'href="https://example.com/tickets?token=header_part_middle_tail"',
    );
    expect(sent?.html).toContain(`>${credential}</code>`);
    expect(sent?.html).not.toContain("<em>part</em>");
  });

  it("applies custom fromName, replyTo, and custom sending domain when provided", async () => {
    const email = platformEmailBinding();
    await deliverOrganizationCommunication(
      {
        EXTERNAL_EFFECTS_MODE: "sandbox",
        PLATFORM_EMAIL: email,
        PLATFORM_EMAIL_FROM: "communications@mail.staging.example.com",
        PLATFORM_EMAIL_MODE: "sandbox",
      },
      {
        ...delivery,
        fromName: "Seattle Men's Chorus",
        organizationName: "Seattle Chorus Legal Name",
        replyTo: "director@seattlechorus.org",
        sendingDomain: "mail.seattlechorus.org",
      },
    );

    const sent = email.send.mock.calls[0]?.[0];
    expect(sent).toMatchObject({
      from: { email: "announcements@mail.seattlechorus.org", name: "Seattle Men's Chorus" },
      replyTo: { email: "director@seattlechorus.org", name: "Seattle Men's Chorus" },
      subject: "Rehearsal",
      to: "singer@example.test",
    });
  });

  it("falls back to organizationName for the sender display name when fromName is unset", async () => {
    const email = platformEmailBinding();
    await deliverOrganizationCommunication(
      {
        EXTERNAL_EFFECTS_MODE: "sandbox",
        PLATFORM_EMAIL: email,
        PLATFORM_EMAIL_FROM: "communications@mail.staging.example.com",
        PLATFORM_EMAIL_MODE: "sandbox",
      },
      {
        ...delivery,
        organizationName: "Lancaster Men's Chorus",
        replyTo: "boxoffice@lancasterchorus.org",
      },
    );

    const sent = email.send.mock.calls[0]?.[0];
    expect(sent).toMatchObject({
      from: { email: "communications@mail.staging.example.com", name: "Lancaster Men's Chorus" },
      replyTo: { email: "boxoffice@lancasterchorus.org", name: "Lancaster Men's Chorus" },
    });
  });

  it("renders indented multi-line bullet continuations as line breaks inside the list item", () => {
    const markdown =
      "### Spring Concert\n- **Location:** Main Hall\n- **Notes:** Arrive at 6:00 PM\n  Wear concert black\n\n  Park in the east lot.";
    const html = renderCommunicationMarkdown(markdown);
    expect(html).toContain(
      '<strong style="color:#17181d;font-weight:700;">Notes:</strong> Arrive at 6:00 PM<br />Wear concert black<br /><br />Park in the east lot.</li></ul>',
    );
    expect(renderCommunicationText(markdown)).toBe(
      "Spring Concert\n- Location: Main Hall\n- Notes: Arrive at 6:00 PM\n  Wear concert black\n\n  Park in the east lot.",
    );
  });

  it("renders ORGANIZATION_LOGO_RENDER_TOKEN safely post-Markdown-escape in email HTML and as organizationName in plain text and SMS", async () => {
    const email = platformEmailBinding();
    await deliverOrganizationCommunication(
      {
        EXTERNAL_EFFECTS_MODE: "sandbox",
        PLATFORM_EMAIL: email,
        PLATFORM_EMAIL_FROM: "communications@mail.staging.example.com",
        PLATFORM_EMAIL_MODE: "sandbox",
      },
      {
        ...delivery,
        contentMarkdown: `${ORGANIZATION_LOGO_RENDER_TOKEN}\n\nWelcome <Singer>!`,
        organizationLogoUrl: "https://alpha.example.test/api/public/logo?v=1&fmt=png",
        organizationName: 'A & B "Choir"',
      },
    );

    const sent = email.send.mock.calls[0]?.[0];
    expect(sent?.html).toContain(
      '<img src="https://alpha.example.test/api/public/logo?v=1&amp;fmt=png" alt="A &amp; B &quot;Choir&quot;" style="max-width:200px;height:auto;display:block;" />',
    );
    expect(sent?.html).toContain("Welcome &lt;Singer&gt;!");
    expect(sent?.html).not.toContain(ORGANIZATION_LOGO_RENDER_TOKEN);
    expect(sent?.text).toContain('A & B "Choir"\n\nWelcome <Singer>!');
    expect(sent?.text).not.toContain("<img");
    expect(sent?.text).not.toContain(ORGANIZATION_LOGO_RENDER_TOKEN);

    const unsafeEmail = platformEmailBinding();
    await deliverOrganizationCommunication(
      {
        EXTERNAL_EFFECTS_MODE: "sandbox",
        PLATFORM_EMAIL: unsafeEmail,
        PLATFORM_EMAIL_FROM: "communications@mail.staging.example.com",
        PLATFORM_EMAIL_MODE: "sandbox",
      },
      {
        ...delivery,
        contentMarkdown: ORGANIZATION_LOGO_RENDER_TOKEN,
        organizationLogoUrl: "javascript:alert(1)",
        organizationName: "Alpha <Choir>",
      },
    );
    const unsafeSent = unsafeEmail.send.mock.calls[0]?.[0];
    expect(unsafeSent?.html).not.toContain("javascript:");
    expect(unsafeSent?.html).toContain(
      '<span style="font-size:18px;font-weight:bold;color:#1b4d3e;">Alpha &lt;Choir&gt;</span>',
    );

    const smsFetcher = vi.fn<(input: string, request: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(Response.json({ messageId: 456 }, { status: 201 })),
    );
    await deliverOrganizationCommunication(
      {
        BREVO_API_KEY: "sandbox-key",
        BREVO_SMS_ALLOWED_RECIPIENTS: "+15550000001",
        BREVO_SMS_SENDER: "MusicSite",
        EXTERNAL_EFFECTS_MODE: "sandbox",
      },
      {
        ...delivery,
        channel: "sms",
        contentMarkdown: `${ORGANIZATION_LOGO_RENDER_TOKEN}: Rehearsal at 7pm`,
        destination: "+15550000001",
        organizationName: "Alpha Choir",
        unsubscribeUrl: null,
      },
      smsFetcher,
    );
    const rawBody = smsFetcher.mock.calls[0]?.[1].body;
    expect(typeof rawBody).toBe("string");
    const smsBody = z
      .object({ content: z.string() })
      .parse(JSON.parse(typeof rawBody === "string" ? rawBody : "{}"));
    expect(smsBody.content).toBe("Alpha Choir: Rehearsal at 7pm");
  });

  it("substitutes {organizationLogo} and {{organizationLogo}} in non-pre-rendered email and SMS while leaving preRenderedBodyHtml untouched", async () => {
    const email = platformEmailBinding();
    await deliverOrganizationCommunication(
      {
        EXTERNAL_EFFECTS_MODE: "sandbox",
        PLATFORM_EMAIL: email,
        PLATFORM_EMAIL_FROM: "communications@mail.staging.example.com",
        PLATFORM_EMAIL_MODE: "sandbox",
      },
      {
        ...delivery,
        contentMarkdown: "{organizationLogo}\n\nThank you!\n\n{{organizationLogo}}",
        organizationLogoUrl: "https://alpha.example.test/api/public/logo",
        organizationName: "Alpha Choir",
      },
    );
    const sent = email.send.mock.calls[0]?.[0];
    const expectedImg =
      '<img src="https://alpha.example.test/api/public/logo" alt="Alpha Choir" style="max-width:200px;height:auto;display:block;" />';
    expect(sent?.html.split(expectedImg).length - 1).toBe(2);
    expect(sent?.html).not.toContain("{organizationLogo}");
    expect(sent?.html).not.toContain("{{organizationLogo}}");
    expect(sent?.text).toContain("Alpha Choir\n\nThank you!\n\nAlpha Choir");
    expect(sent?.text).not.toContain("{organizationLogo}");

    const preRenderedEmail = platformEmailBinding();
    await deliverOrganizationCommunication(
      {
        EXTERNAL_EFFECTS_MODE: "sandbox",
        PLATFORM_EMAIL: preRenderedEmail,
        PLATFORM_EMAIL_FROM: "communications@mail.staging.example.com",
        PLATFORM_EMAIL_MODE: "sandbox",
      },
      {
        ...delivery,
        contentMarkdown: "Literal {organizationLogo} and {{organizationLogo}}",
        organizationLogoUrl: "https://alpha.example.test/api/public/logo",
        organizationName: "Alpha Choir",
        preRenderedBodyHtml: "<p>Literal {organizationLogo} and {{organizationLogo}}</p>",
      },
    );
    const preRenderedSent = preRenderedEmail.send.mock.calls[0]?.[0];
    expect(preRenderedSent?.html).toContain(
      "<p>Literal {organizationLogo} and {{organizationLogo}}</p>",
    );
    expect(preRenderedSent?.text).toContain("Literal {organizationLogo} and {{organizationLogo}}");

    const smsFetcher = vi.fn<(input: string, request: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(Response.json({ messageId: 789 }, { status: 201 })),
    );
    await deliverOrganizationCommunication(
      {
        BREVO_API_KEY: "sandbox-key",
        BREVO_SMS_ALLOWED_RECIPIENTS: "+15550000001",
        BREVO_SMS_SENDER: "MusicSite",
        EXTERNAL_EFFECTS_MODE: "sandbox",
      },
      {
        ...delivery,
        channel: "sms",
        contentMarkdown: "{organizationLogo} & {{organizationLogo}} reminder",
        destination: "+15550000001",
        organizationName: "Alpha Choir",
        unsubscribeUrl: null,
      },
      smsFetcher,
    );
    const rawSmsBody = smsFetcher.mock.calls[0]?.[1].body;
    const smsBody = z
      .object({ content: z.string() })
      .parse(JSON.parse(typeof rawSmsBody === "string" ? rawSmsBody : "{}"));
    expect(smsBody.content).toBe("Alpha Choir & Alpha Choir reminder");
  });
});
