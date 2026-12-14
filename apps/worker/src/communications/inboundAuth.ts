import { normalizeEmail } from "@choir/domain";

export interface InboundAuthCheckInput {
  readonly authenticationResultsHeader: string | null;
  readonly autoSubmittedHeader: string | null;
  readonly envelopeFrom: string;
  readonly inboundBaseAddress?: string | null | undefined;
  readonly parsedFromAddresses: readonly string[];
  readonly platformFromAddress?: string | null | undefined;
  readonly precedenceHeader: string | null;
}

export type InboundAuthResult =
  | { readonly ok: true; readonly senderEmail: string }
  | { readonly ok: false; readonly reason: string };

const BLOCKED_PRECEDENCE = new Set(["auto_reply", "bulk", "junk", "list"]);

function domainOfEmail(email: string): string | null {
  const normalized = normalizeEmail(email);
  const atIndex = normalized.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === normalized.length - 1) return null;
  return normalized.slice(atIndex + 1);
}

function domainsAlign(a: string, b: string): boolean {
  const left = a.trim().toLowerCase().replace(/\.+$/, "");
  const right = b.trim().toLowerCase().replace(/\.+$/, "");
  if (!left || !right) return false;
  return left === right || left.endsWith(`.${right}`) || right.endsWith(`.${left}`);
}

interface ParsedAuthMethod {
  readonly headerD: string | null;
  readonly headerFrom: string | null;
  readonly method: string;
  readonly result: string;
}

function parseAuthenticationResults(header: string): readonly ParsedAuthMethod[] {
  const clauses = header.split(";").slice(1);
  const methods: ParsedAuthMethod[] = [];
  for (const rawClause of clauses) {
    const clause = rawClause.trim();
    if (!clause) continue;
    const match = /^([a-z0-9-]+)\s*=\s*([a-z0-9_-]+)/i.exec(clause);
    if (!match?.[1] || !match[2]) continue;
    const method = match[1].toLowerCase();
    const result = match[2].toLowerCase();
    const dMatch = /\bheader\.d\s*=\s*"?([a-z0-9.-]+)"?/i.exec(clause);
    const fromMatch = /\bheader\.from\s*=\s*"?([a-z0-9.-]+)"?/i.exec(clause);
    methods.push({
      headerD: dMatch?.[1]?.toLowerCase() ?? null,
      headerFrom: fromMatch?.[1]?.toLowerCase() ?? null,
      method,
      result,
    });
  }
  return methods;
}

function checkLoopHeaders(input: InboundAuthCheckInput): string | null {
  const autoSubmitted = input.autoSubmittedHeader?.trim().toLowerCase() ?? "";
  if (autoSubmitted && autoSubmitted !== "no") {
    return "Automated messages cannot be relayed to a group.";
  }
  const precedence = input.precedenceHeader?.trim().toLowerCase() ?? "";
  if (precedence && BLOCKED_PRECEDENCE.has(precedence)) {
    return "Bulk or automated list messages cannot be relayed.";
  }
  return null;
}

function evaluateAuthMethods(
  authHeader: string,
  senderDomain: string,
  envelopeFrom: string,
): string | null {
  const methods = parseAuthenticationResults(authHeader);
  const dmarcEntries = methods.filter((entry) => entry.method === "dmarc");
  const dmarcPassed = dmarcEntries.some(
    (entry) =>
      entry.result === "pass" &&
      (entry.headerFrom === null || domainsAlign(entry.headerFrom, senderDomain)),
  );
  if (dmarcPassed) return null;

  const dmarcFailed = dmarcEntries.some(
    (entry) =>
      entry.result === "fail" || entry.result === "temperror" || entry.result === "permerror",
  );
  if (dmarcFailed) return "DMARC authentication failed.";

  const alignedDkimPass = methods.some(
    (entry) =>
      entry.method === "dkim" &&
      entry.result === "pass" &&
      entry.headerD !== null &&
      domainsAlign(entry.headerD, senderDomain),
  );
  if (alignedDkimPass) return null;

  const envelopeDomain = domainOfEmail(envelopeFrom);
  const alignedSpfPass =
    envelopeDomain !== null &&
    domainsAlign(envelopeDomain, senderDomain) &&
    methods.some((entry) => entry.method === "spf" && entry.result === "pass");
  return alignedSpfPass ? null : "Sender failed aligned SPF/DKIM/DMARC authentication.";
}

export function verifyInboundEmailAuthentication(input: InboundAuthCheckInput): InboundAuthResult {
  const loopError = checkLoopHeaders(input);
  if (loopError) return { ok: false, reason: loopError };

  const envelopeFrom = normalizeEmail(input.envelopeFrom);
  if (!envelopeFrom) {
    return { ok: false, reason: "Bounce or empty-sender messages cannot be relayed." };
  }

  const normalizedFroms = input.parsedFromAddresses
    .map((address) => normalizeEmail(address))
    .filter((address) => address.length > 0);
  if (normalizedFroms.length !== 1) {
    return { ok: false, reason: "Message must have exactly one valid From address." };
  }
  const senderEmail = normalizedFroms[0] ?? "";
  const senderDomain = domainOfEmail(senderEmail);
  if (!senderDomain) {
    return { ok: false, reason: "Sender email address is invalid." };
  }

  const selfAddresses = new Set(
    [input.platformFromAddress, input.inboundBaseAddress]
      .filter((value): value is string => Boolean(value))
      .map((value) => normalizeEmail(value)),
  );
  if (selfAddresses.has(senderEmail) || selfAddresses.has(envelopeFrom)) {
    return { ok: false, reason: "Self-originated email loop rejected." };
  }

  const authHeader = input.authenticationResultsHeader?.trim() ?? "";
  if (!authHeader) {
    return { ok: false, reason: "Missing email authentication results." };
  }

  const authError = evaluateAuthMethods(authHeader, senderDomain, envelopeFrom);
  return authError ? { ok: false, reason: authError } : { ok: true, senderEmail };
}
