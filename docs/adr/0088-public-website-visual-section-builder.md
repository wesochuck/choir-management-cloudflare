# Public Website Visual Section Builder

- Status: Accepted
- Date: 2026-12-14

## Decision

Redesign the Organization Public Website editor into a full-screen WYSIWYG visual workspace built on
the shared public website renderer, structured bounded content sections, and inline ProseMirror
rich-text editing while preserving full backward compatibility with existing websites and immutable
R2 publication snapshots.

### Data Model and Backward Compatibility

Forward-only Organization Durable Object migration 170 adds three nullable JSON columns to the
`public_website_settings` singleton table (`home_sections_json`, `theme_json`, and
`extra_links_json` for navigation external links and footer social links). No index is added because
`public_website_settings` is a primary-key singleton row.

- `home_sections_json` being `NULL` denotes a legacy Home page; readers synthesize the existing
  Hero, Upcoming Performances, About Us rich-text, and Past Performances sequence without rewriting
  saved data or published snapshots.
- Custom pages in `pages_json` accept an optional `sections` array of up to 40 bounded typed
  sections. When `sections` is omitted, readers synthesize a single `rich_text` section from `body`.
  A custom page is publicly routable (HTTP 200 and eligible for navigation) when it has non-empty
  `body` or at least one visible, renderable section.
- Existing scalar fields (`heroHeadline`, `heroSubtitle`, `heroFileId`, `heroPosition`,
  `aboutUsText`, `historyText`, `pages[].body`) remain populated and synced on writes so existing
  contracts, projections, and validation boundaries remain coherent.
- All website content continues to share the existing 500,000 UTF-8 byte settings budget, 50
  distinct content-image limit, and 102 total published-media limit. Image references across
  `homeSections` and `pages[].sections` (hero images, standalone images, image-and-text blocks,
  photo galleries, sponsor logos, and inline `choir-image:<UUID>` Markdown blocks) are collected by
  `websiteContentImageIds`, validated against Organization-owned private uploads, protected from
  file reclamation, and copied into immutable Organization/version-scoped R2 media on publication.

### Section Catalog and Safety

Pages are composed exclusively from typed, bounded sections: `hero` (with 6 responsive layouts,
non-destructive `{ x, y, zoom }` focal/zoom framing, and up to 2 structured buttons), `rich_text`,
`image`, `image_text`, `photo_gallery`, `announcement`, `featured_performance`,
`upcoming_performances`, `donation_appeal`, `audition_info`, `sponsors`, `contact_info`,
`documents`, and `divider`. Arbitrary HTML, inline scripts, custom CSS, and absolute positioning are
not permitted. Rich-text bodies serialize to safe Markdown and render through the shared safe
Markdown renderer. External links, sponsor URLs, social links, and footer embeds enforce `https://`
validation.

### Editor Workspace, Autosave, and Access Control

- `/admin/website` renders a dedicated light-themed editor workspace sharing the live public website
  renderer components (`PublicOrganizationSite` and canvas) so edit mode, preview mode, and visitor
  views cannot drift apart.
- Inline rich-text editing reuses the repository's existing ProseMirror stack with a contextual
  floating toolbar and lossless Markdown round-tripping; drag-and-drop section reordering reuses
  `@dnd-kit/core` with keyboard-accessible move controls; dialogs and menus use `@choir/ui`; editor
  icons use `lucide-react`.
- Draft edits autosave after a bounded debounce using existing optimistic concurrency
  (`expectedDraftRevision` / `website_draft_conflict`) and remain private until explicit publication
  and verification. New pages confirm title and URL slug in a modal before entering the autosaved
  draft so locked slugs (ADR 0071) are never frozen prematurely.
- Scoped Website Editors (ADR 0080) retain full page/section/settings access excluding Google Ads
  analytics (`canManageTracking={false}`) and never receive unauthorized navigation into
  administrative dashboards.

## Rollback

Keep additive nullable columns (`home_sections_json`, `theme_json`, `extra_links_json`) in place;
never reverse migration 170 or mutate immutable published R2 snapshots. Legacy fields (`hero_*`,
`about_us_text`, `history_text`, `pages[].body`) continue to be synced on writes. Retain a
migration-170-aware artifact as the rollback target once section authoring is deployed so older
runtimes cannot overwrite section arrays or drop revision checks.
