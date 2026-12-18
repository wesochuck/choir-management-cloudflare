import { normalizeEmail } from "@choir/domain";

export const DEFAULT_TRUSTED_AUTHSERV_IDS = ["mx.cloudflare.net"] as const;

export interface InboundAuthCheckInput {
  readonly authenticationResultsHeader: string | null;
  readonly autoSubmittedHeader: string | null;
  readonly envelopeFrom: string;
  readonly inboundBaseAddress?: string | null | undefined;
  readonly parsedFromAddresses: readonly string[];
  readonly platformFromAddress?: string | null | undefined;
  readonly precedenceHeader: string | null;
  readonly trustedAuthServIds?: readonly string[] | undefined;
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

interface ParsedAuthResults {
  readonly authServId: string;
  readonly methods: readonly ParsedAuthMethod[];
}

interface CommentStripState {
  commentDepth: number;
  escaped: boolean;
  inQuotes: boolean;
  out: string;
}

function advanceCommentStripState(state: CommentStripState, ch: string): void {
  if (state.escaped) {
    if (state.commentDepth === 0) state.out += ch;
    state.escaped = false;
    return;
  }
  if (ch === "\\" && (state.inQuotes || state.commentDepth > 0)) {
    if (state.commentDepth === 0) state.out += ch;
    state.escaped = true;
    return;
  }
  if (state.commentDepth > 0) {
    if (ch === "(") state.commentDepth += 1;
    else if (ch === ")") {
      state.commentDepth -= 1;
      if (state.commentDepth === 0) state.out += " ";
    }
    return;
  }
  if (ch === '"') {
    state.inQuotes = !state.inQuotes;
    state.out += ch;
  } else if (!state.inQuotes && ch === "(") {
    state.commentDepth = 1;
  } else {
    state.out += ch;
  }
}

/**
 * Strip RFC 5322 comments `( ... )` while respecting double-quoted strings and escapes.
 * Returns null if a comment or quoted string is unclosed (fail closed).
 */
function stripRfc5322Comments(value: string): string | null {
  const state: CommentStripState = { commentDepth: 0, escaped: false, inQuotes: false, out: "" };
  for (const ch of value) {
    advanceCommentStripState(state, ch);
  }
  if (state.commentDepth !== 0 || state.inQuotes || state.escaped) return null;
  return state.out;
}

/** Split on `;` outside double-quoted strings so quoted values cannot inject clauses. */
function splitSemicolonOutsideQuotes(value: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let inQuotes = false;
  let escaped = false;

  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i] ?? "";
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && inQuotes) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && ch === ";") {
      parts.push(value.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}

function parseAuthMethodClause(rawClause: string): ParsedAuthMethod | null {
  const clause = rawClause.trim();
  if (!clause) return null;
  const match = /^([a-z0-9-]+)\s*=\s*([a-z0-9_-]+)/i.exec(clause);
  if (!match?.[1] || !match[2]) return null;
  const dMatch = /(?:^|\s)header\.d\s*=\s*"?([a-z0-9.-]+)"?(?=\s|$)/i.exec(clause);
  const fromMatch = /(?:^|\s)header\.from\s*=\s*"?([a-z0-9.-]+)"?(?=\s|$)/i.exec(clause);
  return {
    headerD: dMatch?.[1]?.toLowerCase().replace(/\.+$/, "") ?? null,
    headerFrom: fromMatch?.[1]?.toLowerCase().replace(/\.+$/, "") ?? null,
    method: match[1].toLowerCase(),
    result: match[2].toLowerCase(),
  };
}

function parseAuthenticationResults(header: string): ParsedAuthResults | null {
  const stripped = stripRfc5322Comments(header);
  if (stripped === null) return null;

  const segments = splitSemicolonOutsideQuotes(stripped);
  const authServSegment = segments[0]?.trim() ?? "";
  // RFC 8601: authserv-id [CFWS authres-version]
  const authServToken = /^([^\s;]+)/.exec(authServSegment)?.[1]?.toLowerCase().replace(/\.+$/, "");
  if (!authServToken) return null;

  const methods: ParsedAuthMethod[] = [];
  for (const rawClause of segments.slice(1)) {
    const parsed = parseAuthMethodClause(rawClause);
    if (parsed) methods.push(parsed);
  }
  return { authServId: authServToken, methods };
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
  trustedAuthServIds: readonly string[],
): string | null {
  const parsed = parseAuthenticationResults(authHeader);
  if (!parsed) {
    return "Email authentication results could not be parsed.";
  }

  const allowedAuthServIds = new Set(
    trustedAuthServIds.map((id) => id.trim().toLowerCase().replace(/\.+$/, "")).filter(Boolean),
  );
  if (!allowedAuthServIds.has(parsed.authServId)) {
    return "Untrusted email authentication service.";
  }

  const { methods } = parsed;
  const dmarcEntries = methods.filter((entry) => entry.method === "dmarc");
  const dmarcPassed = dmarcEntries.some(
    (entry) =>
      entry.result === "pass" &&
      entry.headerFrom !== null &&
      domainsAlign(entry.headerFrom, senderDomain),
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

  const authError = evaluateAuthMethods(
    authHeader,
    senderDomain,
    envelopeFrom,
    input.trustedAuthServIds ?? DEFAULT_TRUSTED_AUTHSERV_IDS,
  );
  return authError ? { ok: false, reason: authError } : { ok: true, senderEmail };
}
