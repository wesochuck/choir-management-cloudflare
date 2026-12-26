---
description:
  Web UI guardrails for multi-tab admin card headers, CSS heading specificity against
  .signed-in-shell, vertical-space discipline, and system email template deep links.
---

# Web Card Layout, Heading Specificity, and Template Deep Links

## Heading specificity against `.signed-in-shell`

- `usability-themes.css` and `shell-refinements.css` load after feature stylesheets and style
  `.signed-in-shell h2` (`clamp(1.2rem, 1.8vw, 1.45rem)`) and `.signed-in-shell h3`
  (`var(--font-size-body)` / `1rem`) at specificity `(0,1,1)`.
- Always note that `:is(h2, h3)` contributes only `(0,0,1)` specificity. When styling card headings
  inside the signed-in shell, use specificity `>= (0,2,1)` (for example,
  `.feature-card > .feature-card__header :is(h2, h3)`) and explicitly set
  `font-size: var(--font-size-body)` and `font-weight: var(--font-weight-bold)`.
- Never use `--font-size-md` (`0.82rem`) for card headings paired with default `1rem` body copy — in
  this repo's token scale, `--font-size-md` is smaller than `--font-size-base` (`0.9rem`) and
  `--font-size-body` (`1rem`).

## Multi-tab card consistency and vertical space

- Keep every tab on an admin workspace (such as Ticketing or Donations) on one inside-card header
  pattern: heading + optional muted `--font-size-sm` description on the left, compact `--sm` actions
  on the right. Do not mix border-notch `<legend>`, bare headings, and inside-card headers across
  sibling tabs.
- Use `<fieldset>` + `<legend className="sr-only">` only when a card groups form controls (which
  also preserves existing `getByRole("group")` and `locator("legend")` test selectors and semantic
  `<h2>` levels); use `<section>` for read-only lists and link cards.
- For `QRCodeShareCard` inside card grids, pass `headingInside` and style the card with
  `align-items: start`, a muted `--font-size-sm` description, `flex: 0 1 auto; min-width: 0` on
  `.public-link-share__url-row a` (so **Copy link** stays beside the URL), and `justify-self: start`
  on grid-child buttons.
- Preserve vertical space:
  - Prefer compact card spacing (`padding: var(--spacing-md); gap: var(--spacing-sm)`).
  - Zero child vertical margins (`margin: 0`) on headers and `.empty-state` inside CSS Grid
    containers — margins do not collapse in Grid.
  - Give `.header > div:first-child` `flex: 1 1 20rem; min-width: 0` and avoid hard `max-width` caps
    (like `65ch`) on header descriptions when no button sits beside them.
  - Do not add `border-y` directly below a bordered table or inside a bordered card (avoids double
    horizontal lines).
  - Pack small filter `<select>` rows to match item count (for example, 3 columns for 3 selects
    instead of leaving an orphan second row).
  - Always put paired buttons and links inside an explicit flex/grid container with `gap`, and set
    `justify-self: start` on standalone submit/action buttons inside CSS Grid forms so they do not
    stretch full width.

## System email template deep links

- Do not duplicate email template lists, raw markdown previews, or template edit dialogs inside
  feature screens, and do not hardcode template UUIDs or generic
  `/admin/communications?tab=templates` URLs when a feature owns specific system templates.
- Link directly with `systemCommunicationTemplateHref(key)` from `@choir/domain` (and
  `systemCommunicationTemplateRegistry[key].title` / `systemCommunicationTemplateIds`). Keep
  editing, resets, and placeholder guides centralized in Communications → Templates
  (`TemplatesPanel.tsx`).
