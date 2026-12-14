import { describe, expect, it } from "vitest";
import { verifyInboundEmailAuthentication } from "./inboundAuth";

describe("verifyInboundEmailAuthentication", () => {
  it("accepts DMARC pass aligned with From header even when envelope differs (SRS/forwarding)", () => {
    const result = verifyInboundEmailAuthentication({
      authenticationResultsHeader:
        "cloudflare.com; spf=pass smtp.mailfrom=srs.forwarder.org; dkim=pass header.d=seattlechorus.org; dmarc=pass header.from=seattlechorus.org",
      autoSubmittedHeader: null,
      envelopeFrom: "bounce+srs@srs.forwarder.org",
      inboundBaseAddress: "groups@musicsite.org",
      parsedFromAddresses: ["Director@SeattleChorus.org"],
      platformFromAddress: "auth@mail.musicsite.org",
      precedenceHeader: null,
    });
    expect(result).toEqual({ ok: true, senderEmail: "director@seattlechorus.org" });
  });

  it("accepts aligned DKIM pass when DMARC is none", () => {
    const result = verifyInboundEmailAuthentication({
      authenticationResultsHeader:
        "cloudflare.com; dkim=pass header.d=gmail.com; dmarc=none header.from=gmail.com",
      autoSubmittedHeader: "no",
      envelopeFrom: "director@gmail.com",
      parsedFromAddresses: ["director@gmail.com"],
      precedenceHeader: null,
    });
    expect(result).toEqual({ ok: true, senderEmail: "director@gmail.com" });
  });

  it("rejects DMARC fail even when SPF passed for another domain", () => {
    const result = verifyInboundEmailAuthentication({
      authenticationResultsHeader:
        "cloudflare.com; spf=pass smtp.mailfrom=attacker.test; dmarc=fail header.from=seattlechorus.org",
      autoSubmittedHeader: null,
      envelopeFrom: "attacker@attacker.test",
      parsedFromAddresses: ["director@seattlechorus.org"],
      precedenceHeader: null,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects unaligned DKIM pass when DMARC is absent", () => {
    const result = verifyInboundEmailAuthentication({
      authenticationResultsHeader: "cloudflare.com; dkim=pass header.d=otherdomain.test",
      autoSubmittedHeader: null,
      envelopeFrom: "other@otherdomain.test",
      parsedFromAddresses: ["director@seattlechorus.org"],
      precedenceHeader: null,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects automated replies, bulk precedence, empty bounce senders, and self-loops", () => {
    const base = {
      authenticationResultsHeader: "cloudflare.com; dmarc=pass header.from=seattlechorus.org",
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
