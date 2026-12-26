import { z } from "zod";

import type { OrganizationStore } from "./organization/OrganizationStore";
import type { CustomDomainParams } from "./workflows/CustomDomainWorkflow";
import type { FleetSchemaParams } from "./workflows/FleetSchemaWorkflow";
import type { ProvisioningParams } from "./workflows/ProvisioningWorkflow";

const appEnvironmentSchema = z.enum(["local", "staging", "production"]);

const startupConfigSchema = z.object({
  APP_ENV: appEnvironmentSchema,
  BUILD_VERSION: z.string().min(1).max(128),
  CANONICAL_HOSTNAME_FIREWALL_MODE: z
    .enum(["cloudflare-inline", "disabled", "fake"])
    .default("fake"),
  CUSTOM_DOMAIN_PROVIDER_MODE: z.enum(["cloudflare", "disabled", "fake"]),
  // "sandbox" enables real external provider calls (including in production); there is no "live" enum value.
  EXTERNAL_EFFECTS_MODE: z.enum(["disabled", "fake", "sandbox"]),
  EMAIL_EVENTS_DLQ_NAME: z.string().min(1).max(128),
  EMAIL_EVENTS_QUEUE_NAME: z.string().min(1).max(128),
  JOBS_DLQ_NAME: z.string().min(1).max(128),
  JOBS_QUEUE_NAME: z.string().min(1).max(128),
  GOOGLE_CLIENT_ID: z.string().min(1).max(256).optional(),
  GOOGLE_OAUTH_REDIRECT_URI: z.url().optional(),
  INBOUND_EMAIL_BASE_ADDRESS: z.email().optional(),
  PLATFORM_EMAIL_FROM: z.email(),
  // "sandbox" enables real Cloudflare Email Sending (including in production); use "capture" or "disabled" locally.
  PLATFORM_EMAIL_MODE: z.enum(["capture", "disabled", "sandbox"]),
  PRODUCT_BASE_DOMAIN: z.string().min(1).max(253),
});

const betterAuthSecretSchema = z.string().min(32).max(4096);
const signedLinkSecretSchema = z.string().min(32).max(4096);
const googleClientSecretSchema = z.string().min(1).max(4096);

export interface Env {
  readonly AI?: Ai | undefined;
  readonly APP_ENV: "staging" | "production" | "local";
  readonly ASSETS: Fetcher;
  readonly AUTH_RATE_LIMITER?: RateLimit | undefined;
  readonly BETTER_AUTH_SECRET: string;
  readonly BREVO_API_KEY?: string | undefined;
  readonly BREVO_SMS_ALLOWED_RECIPIENTS?: string | undefined;
  readonly BREVO_SMS_SENDER?: string | undefined;
  readonly BUILD_VERSION: string;
  readonly CANONICAL_HOSTNAME_FIREWALL_MODE?: "cloudflare-inline" | "disabled" | "fake" | undefined;
  readonly CLOUDFLARE_API_TOKEN?: string | undefined;
  readonly CLOUDFLARE_CUSTOM_HOSTNAMES_ZONE_ID?: string | undefined;
  readonly CLOUDFLARE_WAF_API_TOKEN?: string | undefined;
  readonly CLOUDFLARE_WAF_ZONE_ID?: string | undefined;
  readonly CLOUDFLARE_WAF_RULESET_ID?: string | undefined;
  readonly CLOUDFLARE_WAF_RULE_ID?: string | undefined;
  readonly CLOUDFLARE_WAF_RULE_ACTION?: "block" | "log" | undefined;
  readonly CONTROL_DB: D1Database;
  readonly CUSTOM_DOMAIN_PROVIDER_MODE: "cloudflare" | "disabled" | "fake";
  readonly CUSTOM_DOMAIN_WORKFLOW: Workflow<CustomDomainParams>;
  readonly EMAIL_EVENTS_DLQ_NAME: string;
  readonly EMAIL_EVENTS_QUEUE_NAME: string;
  readonly EXTERNAL_EFFECTS_MODE: "sandbox" | "disabled" | "fake";
  readonly FLEET_SCHEMA_WORKFLOW: Workflow<FleetSchemaParams>;
  readonly GOOGLE_CLIENT_ID?: string | undefined;
  readonly GOOGLE_CLIENT_SECRET?: string | undefined;
  readonly GOOGLE_OAUTH_REDIRECT_URI?: string | undefined;
  readonly INBOUND_EMAIL_BASE_ADDRESS?: string | undefined;
  readonly JOBS_QUEUE: Queue;
  readonly JOBS_DLQ_NAME: string;
  readonly JOBS_QUEUE_NAME: string;
  readonly ORGANIZATION_FILES: R2Bucket;
  readonly ORGANIZATION_STORE: DurableObjectNamespace<OrganizationStore>;
  readonly PLATFORM_EMAIL?: SendEmail | undefined;
  readonly PLATFORM_EMAIL_ALLOWED_RECIPIENTS?: string | undefined;
  readonly PLATFORM_EMAIL_FROM: string;
  readonly PLATFORM_EMAIL_MODE: "sandbox" | "disabled" | "capture";
  readonly PRODUCT_BASE_DOMAIN: string;
  readonly PROVISIONING_WORKFLOW: Workflow<ProvisioningParams>;
  readonly PUBLIC_MUTATION_RATE_LIMITER?: RateLimit | undefined;
  readonly PUBLIC_READ_RATE_LIMITER?: RateLimit | undefined;
  readonly ROUTING_CACHE: KVNamespace;
  readonly SIGNED_LINK_SECRET: string;
  readonly STRIPE_SECRET_KEY?: string | undefined;
  readonly STRIPE_PAYMENTS_ENABLED?: string | undefined;
  readonly STRIPE_WEBHOOK_SECRET?: string | undefined;
  readonly STRIPE_V2_EVENT_DESTINATION_SECRET?: string | undefined;
  readonly STATUS_AUTOMATION_FIXTURE_MODE?: string | undefined;
  readonly WALLETWALLET_API_KEY?: string | undefined;
  readonly TURNSTILE_SECRET_KEY?: string | undefined;
}

export type StartupConfig = z.infer<typeof startupConfigSchema>;

function validateStripeStartupConfig(env: Env): void {
  if (
    (env.APP_ENV === "staging" || env.APP_ENV === "production") &&
    env.STRIPE_PAYMENTS_ENABLED?.trim().toLowerCase() === "true"
  ) {
    if (!env.STRIPE_SECRET_KEY?.trim()) {
      throw new Error("Missing required Stripe secret key (STRIPE_SECRET_KEY).");
    }
    if (!env.STRIPE_WEBHOOK_SECRET?.trim()) {
      throw new Error("Missing required classic Stripe webhook secret (STRIPE_WEBHOOK_SECRET).");
    }
  }
}

function validateGoogleStartupConfig(env: Env): void {
  const googleValues = [
    env.GOOGLE_CLIENT_ID?.trim() ?? "",
    env.GOOGLE_CLIENT_SECRET?.trim() ?? "",
    env.GOOGLE_OAUTH_REDIRECT_URI?.trim() ?? "",
  ];
  const hasGoogleConfig = googleValues.some((value) => value.length > 0);
  if (!hasGoogleConfig) return;

  if (!env.GOOGLE_CLIENT_ID?.trim()) {
    throw new Error("Missing required Google client ID (GOOGLE_CLIENT_ID).");
  }
  if (!env.GOOGLE_CLIENT_SECRET?.trim()) {
    throw new Error("Missing required Google client secret (GOOGLE_CLIENT_SECRET).");
  }
  if (!env.GOOGLE_OAUTH_REDIRECT_URI?.trim()) {
    throw new Error("Missing required Google OAuth redirect URI (GOOGLE_OAUTH_REDIRECT_URI).");
  }
  try {
    new URL(env.GOOGLE_OAUTH_REDIRECT_URI);
  } catch {
    throw new Error("Invalid GOOGLE_OAUTH_REDIRECT_URI: must be a valid URL.");
  }
  googleClientSecretSchema.parse(env.GOOGLE_CLIENT_SECRET);
}

export function validateStartupConfig(env: Env): StartupConfig {
  betterAuthSecretSchema.parse(env.BETTER_AUTH_SECRET);
  signedLinkSecretSchema.parse(env.SIGNED_LINK_SECRET);
  validateStripeStartupConfig(env);
  validateGoogleStartupConfig(env);
  return startupConfigSchema.parse({
    APP_ENV: env.APP_ENV,
    BUILD_VERSION: env.BUILD_VERSION,
    CANONICAL_HOSTNAME_FIREWALL_MODE: env.CANONICAL_HOSTNAME_FIREWALL_MODE ?? "fake",
    CUSTOM_DOMAIN_PROVIDER_MODE: env.CUSTOM_DOMAIN_PROVIDER_MODE,
    EXTERNAL_EFFECTS_MODE: env.EXTERNAL_EFFECTS_MODE,
    EMAIL_EVENTS_DLQ_NAME: env.EMAIL_EVENTS_DLQ_NAME,
    EMAIL_EVENTS_QUEUE_NAME: env.EMAIL_EVENTS_QUEUE_NAME,
    ...(env.GOOGLE_CLIENT_ID ? { GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID } : {}),
    ...(env.GOOGLE_OAUTH_REDIRECT_URI
      ? { GOOGLE_OAUTH_REDIRECT_URI: env.GOOGLE_OAUTH_REDIRECT_URI }
      : {}),
    ...(env.INBOUND_EMAIL_BASE_ADDRESS
      ? { INBOUND_EMAIL_BASE_ADDRESS: env.INBOUND_EMAIL_BASE_ADDRESS }
      : {}),
    JOBS_DLQ_NAME: env.JOBS_DLQ_NAME,
    JOBS_QUEUE_NAME: env.JOBS_QUEUE_NAME,
    PLATFORM_EMAIL_FROM: env.PLATFORM_EMAIL_FROM,
    PLATFORM_EMAIL_MODE: env.PLATFORM_EMAIL_MODE,
    PRODUCT_BASE_DOMAIN: env.PRODUCT_BASE_DOMAIN,
  });
}
