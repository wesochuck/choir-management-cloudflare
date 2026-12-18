import { describe, expect, it } from "vitest";
import { verifyInboundEmailAuthentication } from "./inboundAuth";

describe("verifyInboundEmailAuthentication", () => {
  it("accepts DMARC pass aligned with From header even when envelope differs (SRS/forwarding)", () => {
    const result = verifyInboundEmailAuthentication({
      authenticationResultsHeader:
        "mx.cloudflare.net; spf=pass smtp.mailfrom=srs.forwarder.org; dkim=pass header.d=seattlechorus.org; dmarc=pass header.from=seattlechorus.org",
      autoSubmittedHeader: null,
      envelopeFrom: "bounce+srs@srs.forwarder.org",
      inboundBaseAddress: "groups@musicsite.org",
      parsedFromAddresses: ["Director@SeattleChorus.org"],
      platformFromAddress: "auth@mail.musicsite.org",
      precedenceHeader: null,
    });
    expect(result).toEqual({ ok: true, senderEmail: "director@seattlechorus.org" });
  });

  it("accepts optional RFC 8601 authres-version and trailing dot on trusted authserv-id", () => {
    const result = verifyInboundEmailAuthentication({
      authenticationResultsHeader: "mx.cloudflare.net. 1; dmarc=pass header.from=seattlechorus.org",
      autoSubmittedHeader: null,
      envelopeFrom: "director@seattlechorus.org",
      parsedFromAddresses: ["director@seattlechorus.org"],
      precedenceHeader: null,
    });
    expect(result).toEqual({ ok: true, senderEmail: "director@seattlechorus.org" });
  });

  it("accepts aligned DKIM pass when DMARC is none", () => {
    const result = verifyInboundEmailAuthentication({
      authenticationResultsHeader:
        "mx.cloudflare.net; dkim=pass header.d=gmail.com; dmarc=none header.from=gmail.com",
      autoSubmittedHeader: "no",
      envelopeFrom: "director@gmail.com",
      parsedFromAddresses: ["director@gmail.com"],
      precedenceHeader: null,
    });
    expect(result).toEqual({ ok: true, senderEmail: "director@gmail.com" });
  });

  it("rejects untrusted authserv-id headers", () => {
    for (const header of [
      "evil.example; dmarc=pass header.from=seattlechorus.org",
      "cloudflare.com; dmarc=pass header.from=seattlechorus.org",
      "fake.local; dmarc=pass header.from=seattlechorus.org, mx.cloudflare.net; dmarc=pass header.from=seattlechorus.org",
    ]) {
      const result = verifyInboundEmailAuthentication({
        authenticationResultsHeader: header,
        autoSubmittedHeader: null,
        envelopeFrom: "director@seattlechorus.org",
        parsedFromAddresses: ["director@seattlechorus.org"],
        precedenceHeader: null,
      });
      expect(result.ok).toBe(false);
    }
  });

  it("rejects dmarc=pass when header.from is missing", () => {
    const result = verifyInboundEmailAuthentication({
      authenticationResultsHeader: "mx.cloudflare.net; dmarc=pass",
      autoSubmittedHeader: null,
      envelopeFrom: "director@seattlechorus.org",
      parsedFromAddresses: ["director@seattlechorus.org"],
      precedenceHeader: null,
    });
    expect(result.ok).toBe(false);
  });

  it("strips RFC 5322 comments and fails closed on malformed comments or quotes", () => {
    const commented = verifyInboundEmailAuthentication({
      authenticationResultsHeader:
        "mx.cloudflare.net; dmarc=none (dmarc=pass header.from=seattlechorus.org)",
      autoSubmittedHeader: null,
      envelopeFrom: "other@attacker.test",
      parsedFromAddresses: ["director@seattlechorus.org"],
      precedenceHeader: null,
    });
    expect(commented.ok).toBe(false);

    const unclosedComment = verifyInboundEmailAuthentication({
      authenticationResultsHeader:
        "mx.cloudflare.net; dmarc=pass header.from=seattlechorus.org (unclosed",
      autoSubmittedHeader: null,
      envelopeFrom: "director@seattlechorus.org",
      parsedFromAddresses: ["director@seattlechorus.org"],
      precedenceHeader: null,
    });
    expect(unclosedComment.ok).toBe(false);

    const unclosedQuote = verifyInboundEmailAuthentication({
      authenticationResultsHeader: 'mx.cloudflare.net; dmarc=pass header.from="seattlechorus.org',
      autoSubmittedHeader: null,
      envelopeFrom: "director@seattlechorus.org",
      parsedFromAddresses: ["director@seattlechorus.org"],
      precedenceHeader: null,
    });
    expect(unclosedQuote.ok).toBe(false);
  });

  it("ignores semicolons inside quoted parameter values", () => {
    const result = verifyInboundEmailAuthentication({
      authenticationResultsHeader:
        'mx.cloudflare.net; spf=fail reason="foo; dmarc=pass header.from=seattlechorus.org"',
      autoSubmittedHeader: null,
      envelopeFrom: "attacker@attacker.test",
      parsedFromAddresses: ["director@seattlechorus.org"],
      precedenceHeader: null,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects DMARC fail even when SPF passed for another domain", () => {
    const result = verifyInboundEmailAuthentication({
      authenticationResultsHeader:
        "mx.cloudflare.net; spf=pass smtp.mailfrom=attacker.test; dmarc=fail header.from=seattlechorus.org",
      autoSubmittedHeader: null,
      envelopeFrom: "attacker@attacker.test",
      parsedFromAddresses: ["director@seattlechorus.org"],
      precedenceHeader: null,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects unaligned DKIM pass when DMARC is absent", () => {
    const result = verifyInboundEmailAuthentication({
      authenticationResultsHeader: "mx.cloudflare.net; dkim=pass header.d=otherdomain.test",
      autoSubmittedHeader: null,
      envelopeFrom: "other@otherdomain.test",
      parsedFromAddresses: ["director@seattlechorus.org"],
      precedenceHeader: null,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects automated replies, bulk precedence, empty bounce senders, and self-loops", () => {
    const base = {
      authenticationResultsHeader: "mx.cloudflare.net; dmarc=pass header.from=seattlechorus.org",
      autoSubmittedHeader: null,
      envelopeFrom: "director@seattlechorus.org",
      inboundBaseAddress: "groups@musicsite.org",
      parsedFromAddresses: ["director@seattlechorus.org"],
      platformFromAddress: "auth@mail.musicsite.org",
      precedenceHeader: null,
    };
    expect(
      verifyInboundEmailAuthentication({ ...base, autoSubmittedHeader: "auto-replied" }).ok,
    ).toBe(false);
    expect(verifyInboundEmailAuthentication({ ...base, precedenceHeader: "bulk" }).ok).toBe(false);
    expect(verifyInboundEmailAuthentication({ ...base, envelopeFrom: "" }).ok).toBe(false);
    expect(
      verifyInboundEmailAuthentication({
        ...base,
        parsedFromAddresses: ["auth@mail.musicsite.org"],
      }).ok,
    ).toBe(false);
  });
});
