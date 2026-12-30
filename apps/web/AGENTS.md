# Web Application Agent Instructions

These instructions inherit the repository root `AGENTS.md` and apply under `apps/web/`.

## React and Browser State

- Keep infrastructure details and business rules out of React. Consume typed contracts and domain
  helpers instead.
- Do not import React only for JSX; use type-only imports when needed.
- Follow Hook purity and exhaustive-dependency rules. Do not place hooks below early returns or call
  impure functions during render.
- Do not blindly copy query data into local state. Background refetches must not erase unsaved
  input.
- Do not render editable forms from fallback query values while initial data is loading. Show an
  explicit loading state and initialize drafts from confirmed data.
- Do not silently hide optional pickers or form fields by falling back to `[]` when a supporting
  lookup query is loading or errored. Surface an explicit loading state while `isPending` and an
  error notice with a retry action when `isError`; hide the field only after the query succeeds with
  no options (when hiding empty pickers is intended).
- Preserve typed mutation errors through the browser client and UI. Prefer stable error codes and
  actionable messages; test success, validation, authorization, and operational failures.
- Keep localized date displays, browser control values, and ISO timestamps distinct. Normalize
  date/time input before timezone conversion and use deterministic timezone tests.
- For camera features, wait for `loadedmetadata` and successful `video.play()` before enabling
  capture. Stop media tracks when closing or unmounting.
- Signed-link public views (`/player`, `/rsvp`, `/poll`, `/auditions`, `/unsubscribe`) require that
  signed-link tokens survive reloads, bookmarking, mobile background tab restoration, and normal
  client navigation. URL manipulation must never remove, alter, or accidentally expose the required
  signed-link token. Tests should assert that the token remains present and intact across relevant
  transitions; `history.replaceState` or other History APIs are acceptable only if they preserve the
  security and lifecycle contract of the token.
- Public views and components consuming signed-link or API payloads must handle null, undefined, and
  omitted fields defensively against contract schemas, using type guards verified against meaningful
  states.
- The web application supports an intentional subset of the W3C MediaSession action set (`play`,
  `pause`, `previoustrack`, `nexttrack`, `seekbackward`, `seekforward`, `seekto`). Unsupported
  actions must be handled safely, browser capability checks must remain typed, and undocumented or
  vendor-specific actions must not be used casually.
- Distinguish between simulated media tests and real media-path tests:
  - **Simulated media tests:** Mock `HTMLMediaElement.prototype.play` / `pause` via
    `page.addInitScript` to dispatch `loadedmetadata`, `canplay`, and `play` events
    deterministically for UI button behavior, state transitions, MediaSession handlers, and UI
    synchronization in headless browsers without hardware audio devices.
  - **Real media-path tests:** Required when verifying actual media loading, codec/browser
    compatibility, network behavior, and playback failures. A mocked `play()` must not be considered
    proof that real media playback works.
- Always use `lazyWithRetry` / `importWithRetry` from `src/offline/chunkRecovery.ts` instead of raw
  `React.lazy` for code-split views and top-level dynamic imports, and keep
  `installChunkErrorHandling()` active in `src/main.tsx`. This ensures post-deployment chunk
  mismatches trigger a single bounded reload (when online) rather than unmounting into a blank page.
- Preserve the split caching contract across `apps/web/public/_headers` and `apps/web/public/sw.js`:
  - HTML documents (`/*`) and `/sw.js` must use `Cache-Control: no-cache` so browsers revalidate the
    ~1 KB HTML shell via ETag (`304 Not Modified`) while still falling back to the cached shell when
    offline.
  - Content-hashed bundles under `/assets/*` must use
    `Cache-Control: public, max-age=31536000, immutable`.
  - `apps/web/public/sw.js` must verify `Content-Type` (`!isHtmlResponse(response)`) before caching
    or serving static assets so Cloudflare's `single-page-application` `index.html` fallback for a
    missing old chunk is never cached under a `.js` or `.css` asset key.
  - Scope `PRECACHE_MANIFEST` in `apps/web/vite.config.ts` via the Rollup `generateBundle`
    transitive static dependency closure (`imports`, `viteMetadata.importedCss`,
    `viteMetadata.importedAssets`) for entry and offline Practice Player chunks (`App`, `PlayerApp`,
    `PublicPlayerView`), while hashing all built assets for cache rotation. Never precache by
    filename prefix alone (breaks offline Practice Player reloads on missing shared chunks).
    Register `/sw.js` eagerly on `load` for Practice Player paths (`isPracticePlayerPath`) and defer
    registration to idle on other routes so precaching does not contend with login or `/admin`.
- Keep `GET /api/organization/auth-status` shell bootstrap additive (`X-Choir-Bootstrap` header with
  optional `bootstrap` and `platformMfaStatus` fields) and preserve fallback to individual endpoints
  in `useOrganizationShellBootstrap.ts` when `bootstrap` is omitted by mocked E2E specs. Seed
  TanStack Query caches via `seedShellBootstrapQueries()` before mounting the shell. In `App.tsx`,
  do not treat `serviceState === "ready"` as proof that `getHealth()` completed—public routes start
  with `serviceState === "ready"` before any health fetch; gate health fetches on `healthResolved`.

## TanStack Query (Server State)

- Use `@tanstack/react-query` directly for authenticated server state, polling (`refetchInterval`),
  and debounced search/preview queries. Do not build custom wrapper layers around TanStack Query or
  hand-roll `useEffect` + `AbortController` data loaders for new screens.
- Keep the shared application `QueryClient` in `src/api/queryClient.ts` (including its
  `focusManager` listener for `visibilitychange` + `window` `focus`). Call `appQueryClient.clear()`
  on every sign-out and impersonation entry/exit so tenant data never leaks across sessions.
- Register every query key in `src/api/queryKeys.ts` (pruned to active keys only). Reuse the shared
  30s-stale core Organization `queryOptions` factories in `src/account/hooks/organizationQueries.ts`
  (`events`, `venues`, `calendarSettings`, `rosterConfiguration`, `profiles`, `memberships`,
  `music`). Keep `organizationQueries.ts` outside `src/api/` so `vi.mock("../api")` intercepts
  `queryFn` calls cleanly in tests.
- Choose the matching TanStack Query v5 primitive:
  - `useQuery` + `queryOptions` for standard reads and keyed page-by-page pagination (with
    `placeholderData: keepPreviousData`).
  - For list, table, report, and search queries whose `queryKey` changes with user-controlled
    filters (search text, dropdowns, tabs, date ranges, or cursors), set
    `placeholderData: keepPreviousData`, keep filter/search controls mounted outside loading gates,
    gate only the initial empty load on `isPending` (never replace the view on `isFetching`), and do
    not clear results to `[]` while debouncing. Do **not** use `keepPreviousData` across
    entity-identity or security boundaries (tenant switches, or opening a different record in an
    editor or detail dialog).
  - `useInfiniteQuery` for append-style "Load more" cursor lists (`initialPageParam`,
    `getNextPageParam`, `fetchNextPage`).
  - `useMutation` for self-contained writes, updating or invalidating affected `queryKeys.*` on
    success (pass `exact: true` when a parent key prefix would clobber a child key just updated via
    `setQueryData`). Keep multi-field settings forms on `usePersistedDraft` / `SaveCoordinator`.
  - `queryClient.query(options)` (never deprecated `fetchQuery` or `prefetchQuery`, which ESLint
    `@typescript-eslint/no-deprecated` rejects) for imperative reads and route prefetching
    (`src/account/hooks/prefetchOrganizationRoute.ts`, gated to the `organization` workspace with
    satisfied MFA and a 100ms hover dwell on sidebar links).
- Avoid calling `invalidateQueries` on the same key (or an ancestor prefix) immediately after
  `setQueryData` when the mutation response is already authoritative; pass `exact: true` when
  invalidating a parent key that shares a prefix with a freshly updated child key (for example,
  `directory` vs. `[...directory, "self"]`).
- When a debounced, toggleable, or modal-scoped query must abort an in-flight request on input
  change, disable, or close, call `queryClient.cancelQueries({ queryKey })` in effect cleanup
  (flipping `enabled: false` alone does not abort an active `AbortSignal` in TanStack Query v5).
- Before adding sidebar/route prefetching or eager background queries, verify every prefetched
  endpoint is mocked in `apps/web/e2e/fixtures/apiMocks.ts` (or in the relevant spec) so strict
  Playwright E2E suites (`strict: true`) do not fail on unexpected requests.
- In UI/hook tests, use `createTestQueryClient()`, `createQueryClientWrapper()`, and
  `renderWithQueryClient` from `src/shared/queryTestUtils.tsx` (do not set `gcTime: 0`). Under
  `vi.useFakeTimers()`, flush TanStack Query notifications with `vi.advanceTimersByTimeAsync(0)` in
  a separate `act()`.

## Components and Accessibility

- Use repository-owned primitives from `@choir/ui`, built on Radix, for dialogs, confirmations,
  tables, and other shared interactions. Do not introduce Shoelace or Web Awesome implementations.
- Full-page settings views, configuration forms, and editable entity pages must use
  `usePersistedDraft` (or register with `SaveCoordinator` via `useSaveRegistration`) with explicit
  baseline snapshotting, pure boolean `dirty` computation, and snapshot concurrency isolation so the
  unified `SaveBar` appears and in-app navigation, tab switching, workspace switching, sign-out, and
  window unload are guarded with accessible confirmation prompts before discarding unsaved edits.
- Modal dialogs with editable form fields must use the `@choir/ui` `Dialog` component and pass
  `dirty` (or rely on `Dialog`'s built-in input dirty tracking). Cancel buttons inside dialogs must
  be wrapped in `<DialogClose asChild><button ... type="button">Cancel</button></DialogClose>`
  rather than calling `onClose()` directly, ensuring that dismissal attempts (Cancel button, Escape
  key, backdrop click, or header close button) prompt with a confirmation dialog before discarding
  unsaved edits.
- Destructive actions require a danger-styled confirmation with a visible Cancel action.
- Icon-only controls require accessible labels. Hide decorative icons from assistive technology.
- Use the shared `DataTable` for tabular data and preserve its mobile-card behavior.
- Displayed data columns must have sortable, keyboard-accessible headers unless a documented product
  reason makes a column non-sortable. Action columns are not data columns.
- Performer eligibility is a non-empty `voicePart`, not an authorization role.
- Use the exact product language in `CONTEXT.md`: Organization, Organization Profile, Organization
  Membership, Platform Administrator, and On Break in the UI; use `Idle` in storage, API, and CSV.

## Help Center authoring

1. Start in the affected workspace and walk through the task as its intended user. Extend an
   existing guide when the task belongs there. Add a guide when the workflow needs its own entry
   point. Write the prerequisites, visible control labels, steps, expected result, and recovery from
   common problems. Distinguish what members, administrators, and other affected roles can do.
2. Update [the help index](src/account/help/indexMeta.ts) with the guide's stable slug, audience,
   category, applicable module, and words users will search for. Map the actual screen in
   `routePatterns`, including the query key and value when a tab has its own workflow. Search uses
   the title, summary, and keywords. Include important terms from the steps in that metadata.
3. Write the sections in the matching [content file](src/account/help/content/) using the existing
   `HelpArticle` structure. If you add a content file, include its articles in
   [the content registry](src/account/help/content/index.ts). Use registered feature IDs for
   Organization actions and declare the audience and module on direct route links when applicable.
   Add related guides the reader can use and define new product terms in
   [the glossary](src/account/help/content/glossary.ts). Use [project terminology](../../CONTEXT.md)
   and the existing `{performer}` and `{part}` placeholders for Organization-specific labels.
4. Use **Open help** on the feature screen, search for the task in the Help Center, and follow its
   action links through to the expected screen or tab. Check the affected roles and disabled-module
   behavior. Add a focused route-match, search, or UI assertion when the change introduces a new
   entry point or visibility rule.

Run the content and component checks from the repository root.

```sh
npm run test:unit -- apps/web/src/account/help/integrity.test.ts
npm run test:ui -- apps/web/src/account/components/HelpCenter/HelpCenter.ui.test.tsx
```

For changes to help navigation or presentation, also run `npm run test:e2e -- help-center.spec.ts`
and check keyboard interaction and a narrow viewport.

## Styling

- Tailwind CSS v4 is imported from `apps/web/src/main.css` and coexists with layered BEM component
  styles under `apps/web/src/styles/`.
- Design tokens live in the `@theme` block in `main.css`. `theme.css` is the ordered stylesheet
  manifest, and `tokens.css` owns aliases, control geometry, and dark-theme overrides.
- Prefer Tailwind utilities for new UI and retain BEM classes for existing components. Preserve the
  import and cascade order in `theme.css`. Never introduce an undefined BEM class name in JSX:
  before using a BEM class, verify it exists in `apps/web/src/styles/` or add its rule there (or use
  Tailwind utilities instead). When wrapping controls in a new `<div>` inside an existing flex/grid
  container (such as `.page-heading--actions`), check for broad `> div` child selectors so the
  wrapper does not inherit unintended `flex` or `grid` sizing.
- Keep all screen-level component and theme stylesheets in the single `@layer components` layer
  (`theme < base < components < components-print < utilities`, reserving `@layer components-print`
  exclusively for `print.css`). Do not introduce higher-precedence screen layers above
  `@layer components`: cascade layers override selector specificity and break higher-specificity
  rules across `signed-in-shell.css`, `usability-themes.css`, and feature modules. Before
  code-splitting a stylesheet out of `theme.css` into a lazy route, audit its selectors for
  cross-route reuse (such as `.ticketing-tabs`, `.account-grid`, `.account-list`) and move any
  route-specific mobile `@media` overrides from `modules-public.css` to the bottom of that split
  stylesheet using standard CSS properties and design tokens (not `@apply` with custom theme
  utilities), so lazy `<link>` load order never overrides mobile breakpoints.
- Do not use eyebrows (small uppercase kicker labels above headings). Use the `h1`/`h2` with
  `page-heading__description` or section-heading copy directly. `npm run check:no-eyebrows` and the
  global `.eyebrow` E2E assertion enforce this.
- Keep card and fieldset headers vertically compact: omit redundant or self-evident `.field-help`
  instructional lines (for example, explaining that filter buttons filter the list below). Avoid
  creating a separate top header row solely for summary pills or secondary actions when they can sit
  inline on the right side of the primary control row (using `.button--control-height` so inline
  buttons align with neighboring inputs and selects).
- Under Tailwind v4 preflight (`p` and heading margins reset to `0`) and global `width: 100%` form
  control rules:
  - Never place a button and adjacent `.field-help`, status text, or section description inside an
    unstyled `<div>`. Use an explicit flex/grid container with `gap` (such as
    `.section-heading--actions` for a description + action button header, or a flex-column wrapper
    with `gap: var(--spacing-xs)` for a standalone button + help/status text).
  - In horizontal flex toolbars containing `<input>` or `<select>`, set `width: auto` (at
    specificity matching or exceeding the form reset) alongside `flex` so controls stay on a single
    row on desktop instead of wrapping to full width.
  - In repeating multi-row CSS grids where rows render different-length action labels (such as
    `Remove` vs. `Manage assignments`), use a consistent fixed track width for the action column on
    desktop (with `justify-self: end; white-space: nowrap`, resetting to `stretch` on narrow
    viewports) rather than `auto`, so sibling input columns remain vertically aligned across rows.
  - Never invent or assume generic CSS utility class names in JSX (such as `stack-*`,
    `button-group`, or `checkbox-group`). Verify that every non-Tailwind class exists in an
    always-loaded stylesheet imported by `apps/web/src/styles/theme.css` (for example,
    `.checkbox-grid` in `forms-layouts.css`), or define scoped semantic classes under
    `@layer components` using `--spacing-*` tokens.
  - Keep shared layout classes used across multiple routes (such as `.checkbox-grid` for
    `.checkbox-row` groups, which are `display: inline-flex`) in an always-loaded stylesheet under
    `theme.css`—never in a lazy-loaded route stylesheet like `seating-editor-layout.css`—so spacing
    does not depend on route visit order.
- Because `.data-table` sets a global `min-width: 42rem` and `.data-table-container` lacks
  `min-width: 0`, embedding a `DataTable` inside a CSS Grid (especially inside an `overflow: hidden`
  panel or narrow settings column) stretches an implicit `auto` track and silently clips sibling
  controls. Always set `grid-template-columns: minmax(0, 1fr)` on the grid body and `min-width: 0`
  on `.data-table-container` (or its wrapper); for compact tables that fit comfortably in the
  column, also override `.data-table { min-width: 0; }` on a scoped wrapper.
- Redefine tokens for dark mode instead of adding raw component-level dark-mode overrides.
- Use the existing `--font-size-*`, `--line-height-*`, `--font-weight-*`, `--radius-*`, and
  `--shadow-*` scales. Adjust the nearest shared token when a scale step is genuinely wrong rather
  than adding a one-off raw value.
- Native single-select `<select>` elements use `appearance: none` with the shared theme-aware
  `--select-chevron-image` inset by `var(--spacing-sm)` (restored to `appearance: auto` under
  `forced-colors: active`) and readable option colors in both themes. Keep `select[multiple]` and
  `.public-player__part-picker-select` on native appearance.
- For custom `<details>` dropdowns, match `.music-genre-filter summary::after`: use `⌃`, rotate it
  180 degrees while closed, and return it to 0 degrees while open.
- Inline form action buttons placed in the same row as `<input>` or `<select>` controls (such as
  inline search bars, copy rows, quick-add performance actions, or scanner toolbars) must match
  `--control-height` (`2.5rem` / `40px`) using
  `height: var(--control-height); min-height: var(--control-height); padding: 0.55rem 0.75rem; box-sizing: border-box;`
  (or `.button--control-height`) so that their top and bottom baselines align seamlessly with
  neighboring inputs. Standalone buttons in dialog footers (`.dialog__actions`) and floating save
  bars retains standard full-size control styling (`min-height: 3rem`).
- Single-line checkbox and radio labels (`.checkbox-row`, `.checkbox-field`, `.checkbox-label`,
  `.field-checkbox`) must center the input box with its label text
  (`align-items: center; margin: 0`), reserving `align-items: flex-start` and
  `margin-top: var(--spacing-3xs)` only for multi-line choice blocks containing
  `.choice-field__content`, `.field-help`, or `small`. When a single-line checkbox label or custom
  `<details>` dropdown summary sits in the same horizontal row as `<input>`, `<select>`, or
  `.button--control-height` controls, it must match `--control-height` (`2.5rem` / `40px`) so all
  controls share a vertical midline. `npm run check:control-alignment` and the E2E control-row
  alignment audit in `apps/web/e2e/responsive.audit.spec.ts` enforce this.
- Modal action bars must never allow scrolled content to peek below or beside them. Prefer passing
  dialog footer buttons via the `Dialog` `footer` prop (`.dialog__footer`, rendered as a flex
  sibling outside `.dialog__body`). `Dialog` already wraps `footer` in
  `<div className="dialog__actions dialog__footer">`, so pass footer buttons directly (or in a React
  Fragment `<>...</>`) and never nest another `.dialog__actions` wrapper inside `footer`. When
  `.dialog__actions` / `.track-import-review-footer` is rendered inside `.dialog__body`, keep
  `.dialog__body` at `padding-bottom: 0` with full-bleed negative inline margins
  (`margin-inline: calc(-1 * var(--spacing-lg))`) and opaque bottom/inline padding on the sticky
  footer without `border-radius`. `npm run check:control-alignment` and
  `apps/web/e2e/responsive.audit.spec.ts` enforce this.

## Web Verification

- Run focused component or browser tests for changed flows. For `*.ui.test.{ts,tsx}` files, use
  `npm run test:ui -- <path>` (which loads the root `vitest.ui.config.ts`; default `vitest run`
  excludes UI tests). For direct Playwright runs covering Practice Recording Loudness (such as
  `music-catalog.spec.ts`), pass `VITE_PRACTICE_LOUDNESS_ENABLED=true` so
  `scripts/run-e2e-servers.mjs` builds `@choir/web` with the loudness panel enabled (matching
  `npm run check:release`).
- Check light and dark themes, responsive layouts, focus states, keyboard interactions, and relevant
  print views after visual-system changes.
- Follow the root release order: commit the candidate locally, qualify the clean commit with
  `npm run check:release`, then push. Staging reuses matching evidence under ADR 0051; see
  `docs/runbooks/staging-deployment.md`. Do not repeat the full gate solely because deployment is
  the next step.
- For layout fixes inside `overflow: hidden` containers, do not rely on Playwright `toBeVisible()`
  alone (it passes when an element is partially clipped). Assert bounding-box containment against
  the clipping container (for example,
  `childBox.x + childBox.width <= panelBox.x + panelBox.width`).
