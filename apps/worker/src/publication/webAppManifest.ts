import type { Env } from "../env";
import { setSecurityHeaders } from "../router";
import { evaluateEdgeRateLimit } from "../security/edgeRateLimit";
import { resolveOrganization } from "../tenancy/resolveOrganization";
import { readPublishedOrganization } from "./publishOrganization";

const DEFAULT_APP_NAME = "Choir Management";
const DEFAULT_SHORT_NAME = "Choir Portal";
const DEFAULT_DESCRIPTION =
  "Your choir schedule, RSVPs, practice tracks, sheet music, and updates.";
const DEFAULT_THEME_COLOR = "#173f5f";
const DEFAULT_BACKGROUND_COLOR = "#f8fafc";
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

const MANIFEST_ICONS = [
  {
    purpose: "any",
    sizes: "192x192",
    src: "/icon-192.png",
    type: "image/png",
  },
  {
    purpose: "any",
    sizes: "512x512",
    src: "/icon-512.png",
    type: "image/png",
  },
  {
    purpose: "maskable",
    sizes: "512x512",
    src: "/icon-maskable-512.png",
    type: "image/png",
  },
] as const;

export interface WebAppManifest {
  readonly background_color: string;
  readonly description: string;
  readonly display: "standalone";
  readonly icons: typeof MANIFEST_ICONS;
  readonly id: string;
  readonly name: string;
  readonly scope: string;
  readonly short_name: string;
  readonly start_url: string;
  readonly theme_color: string;
}

function deriveShortName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) return DEFAULT_SHORT_NAME;
  const chars = Array.from(trimmed);
  if (chars.length <= 12) return trimmed;
  // Prefer a leading word boundary within 12 characters so Home Screen labels stay readable.
  const slice = chars.slice(0, 12).join("");
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace >= 4) {
    return slice.slice(0, lastSpace).trim();
  }
  return slice.trim();
}

function defaultManifest(startUrl = "/"): WebAppManifest {
  return {
    background_color: DEFAULT_BACKGROUND_COLOR,
    description: DEFAULT_DESCRIPTION,
    display: "standalone",
    icons: MANIFEST_ICONS,
    id: "/",
    name: DEFAULT_APP_NAME,
    scope: "/",
    short_name: DEFAULT_SHORT_NAME,
    start_url: startUrl,
    theme_color: DEFAULT_THEME_COLOR,
  };
}

export function buildWebAppManifest(options: {
  readonly accentColor?: string | undefined;
  readonly orgName?: string | null | undefined;
  readonly orgSlug?: string | null | undefined;
  readonly publishedName?: string | null | undefined;
  readonly routeKind: "canonical" | "custom_public";
}): WebAppManifest {
  const startUrl = options.routeKind === "custom_public" ? "/" : "/dashboard";
  const publishedName = options.publishedName?.trim();
  const orgName = options.orgName?.trim();
  const orgSlug = options.orgSlug?.trim();
  const explicitName =
    publishedName && publishedName.length > 0
      ? publishedName
      : orgName && orgName.length > 0
        ? orgName
        : null;
  const resolvedName = (explicitName ?? DEFAULT_APP_NAME).slice(0, 120);
  const shortName =
    orgSlug && orgSlug.length > 0
      ? orgSlug
      : explicitName
        ? deriveShortName(resolvedName)
        : DEFAULT_SHORT_NAME;
  const themeColor =
    options.accentColor && HEX_COLOR_PATTERN.test(options.accentColor)
      ? options.accentColor
      : DEFAULT_THEME_COLOR;

  return {
    ...defaultManifest(startUrl),
    name: resolvedName,
    short_name: shortName,
    theme_color: themeColor,
  };
}

export function createWebAppManifestResponse(
  manifest: WebAppManifest,
  method: "GET" | "HEAD" = "GET",
): Response {
  const response = new Response(method === "HEAD" ? null : JSON.stringify(manifest), {
    headers: {
      "cache-control": "public, max-age=300",
      "content-type": "application/manifest+json; charset=utf-8",
      vary: "Host",
    },
    status: 200,
  });
  setSecurityHeaders(response.headers);
  return response;
}

export async function handleWebAppManifestRequest(
  request: Request,
  requestUrl: URL,
  env: Env,
): Promise<Response> {
  const method = request.method === "HEAD" ? "HEAD" : "GET";
  const rateLimited = await evaluateEdgeRateLimit({
    clientIp:
      request.headers.get("cf-connecting-ip") ??
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      undefined,
    env,
    limiterName: "PUBLIC_READ_RATE_LIMITER",
    operation: "web_app_manifest",
    requestId: crypto.randomUUID(),
  });
  if (rateLimited) {
    setSecurityHeaders(rateLimited.headers);
    return method === "HEAD"
      ? new Response(null, { headers: rateLimited.headers, status: rateLimited.status })
      : rateLimited;
  }

  let manifest = defaultManifest();

  try {
    const resolved = await resolveOrganization(requestUrl, env);
    if (resolved.ok) {
      const [orgRow, published] = await Promise.all([
        env.CONTROL_DB.prepare(
          "SELECT name, slug FROM organizations WHERE id = ? AND lifecycle_state = 'active' LIMIT 1",
        )
          .bind(resolved.value.organizationId)
          .first<{ readonly name: string; readonly slug: string }>()
          .catch(() => null),
        readPublishedOrganization(env, resolved.value.organizationId).catch(() => null),
      ]);

      if (orgRow) {
        manifest = buildWebAppManifest({
          accentColor: published?.projection.payload.settings.theme?.accentColor,
          orgName: orgRow.name,
          orgSlug: orgRow.slug,
          publishedName: published?.projection.payload.organizationName,
          routeKind: resolved.value.routeKind,
        });
      }
    }
  } catch {
    manifest = defaultManifest();
  }

  return createWebAppManifestResponse(manifest, method);
}
