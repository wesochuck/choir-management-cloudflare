-- Email-In Group Aliases routing index and provider receipt route source_kind expansion (ADR 0087).
-- Control-plane D1 holds only the thin routing index mapping active routing_tag values
-- to (organization_id, alias_id); Organization Durable Objects remain authoritative.

CREATE TABLE inbound_email_alias_routes (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  alias_id TEXT NOT NULL,
  routing_tag TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('active', 'disabled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, alias_id)
) STRICT;

CREATE INDEX idx_inbound_email_alias_routes_org
  ON inbound_email_alias_routes(organization_id, status);

-- Expand email_provider_routes.source_kind without changing existing route identities or state.
CREATE TABLE email_provider_routes_expanded (
  id TEXT PRIMARY KEY NOT NULL,
  provider TEXT NOT NULL CHECK (provider = 'cloudflare_email'),
  source_kind TEXT NOT NULL CHECK (source_kind IN (
    'communication_delivery',
    'compliance_reminder',
    'checkout_reminder',
    'inbound_relay_receipt',
    'ticket_notification',
    'audition_notification',
    'payment_notification',
    'platform_auth',
    'test_email'
  )),
  source_id TEXT NOT NULL,
  organization_id TEXT REFERENCES organizations(id),
  destination TEXT NOT NULL,
  provider_message_id TEXT,
  state TEXT NOT NULL CHECK (state IN ('pending', 'accepted', 'unknown')),
  created_at TEXT NOT NULL,
  accepted_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (provider, source_kind, source_id),
  UNIQUE (provider, provider_message_id)
) STRICT;

INSERT INTO email_provider_routes_expanded
  (id, provider, source_kind, source_id, organization_id, destination,
   provider_message_id, state, created_at, accepted_at, updated_at)
SELECT id, provider, source_kind, source_id, organization_id, destination,
       provider_message_id, state, created_at, accepted_at, updated_at
FROM email_provider_routes;

DROP TABLE email_provider_routes;
ALTER TABLE email_provider_routes_expanded RENAME TO email_provider_routes;

CREATE INDEX email_provider_routes_provider_message_id
  ON email_provider_routes(provider_message_id)
  WHERE provider_message_id IS NOT NULL;

CREATE INDEX email_provider_routes_pending
  ON email_provider_routes(state, updated_at);
