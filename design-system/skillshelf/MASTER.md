# Design System Master File

> **LOGIC:** When building a specific page, first check `design-system/skillshelf/pages/[page-name].md`.
> If that file exists, its rules **override** this Master file. If not, follow the rules below.

---

**Project:** Kitkeeper
**Direction:** Workbench "Aurora" (chosen 2026-11-01, restyles the 2026-10-31 teal Workbench, which replaced the v0.1 "code dark + run green" dashboard)
**Source:** ui-ux-pro-max: *Aurora UI* glow and gradient, a light *Glassmorphism* card, *Minimalism & Swiss Style* structure, Geist type. Colours adjusted so every text pair passes WCAG AA.
**Dials:** Variance 4 (calm, a little expressive) · Motion 2 (subtle) · Density 7 (dense list, roomy chrome)

---

## Principles

- **A glowing canvas with frosted cards.** The window background has three faint glows (teal top-left, violet top-right, pink bottom-right). Content (the list, details, overview tiles, the queue) sits on frosted cards: the surface colour at 78% (72% in dark) with a 20px backdrop blur, a soft shadow and a hairline edge. The glow, the gradient and the glass belong to Workbench only; the other palettes stay flat and opaque.
- **Violet is for action and place.** It marks the active rail item, links, switches and focus. Primary buttons use the violet-to-teal gradient with a soft violet glow.
- **Orange means "update".** Use it only for update status, update buttons and update risk flags, so a pending update is the one warm thing on screen. Risk flags on a plugin you haven't installed yet (Discover) use the info tint.
- **Status is never colour alone.** Every chip has an icon and text. Every chart has a text alternative (`role="img"` plus `aria-label`).
- **Components use semantic tokens only** (`bg-surface`, `text-muted`, `bg-warn`…), never raw hex.

## Themes

Five palettes, each with a light and a dark block in `src/index.css` that defines every token below. The table shows Workbench, the default.

| Palette | Accent | Notes |
|---|---|---|
| Workbench | violet, violet-to-teal gradient | Default. Glow, gradient primary buttons and frosted cards |
| Graphite | near-black / near-white | Monochrome, so orange updates are the only colour |
| Indigo | blue indigo (`#3B5BDB` / `#91A7FF`) | Cool slate surfaces, flat. Bluer than Workbench's violet so the two stay apart |
| Rose | rose | Updates use amber so they stay distinct from the accent |
| High contrast | dark blue / sky | 7:1 text, hard borders instead of shadows, inverted active rail item |

**Accent colours.** Settings → Appearance can replace a palette's accent with violet, blue, teal, green or pink. Each is a light and a dark `[data-accent]` block in `src/index.css` that sets `--accent` (+`-hover`, `-fg`), `--ring`, `--nav-active` (+`-fg`), and the Workbench-only `--accent-grad` and `--accent-glow`. High contrast always keeps its own. Workbench's picker leaves out Violet, its own accent (`ownAccent` in `prefs.ts`). There is no orange, amber or red accent, because orange means "update" and red means danger.

`node scripts/contrast.mjs` (part of `make check` and CI) checks every text pair of every theme, every accent on every other palette, including chips on their own 12% tints, and `--accent-fg` on every `--accent-grad` stop and halfway between stops.

## Tokens (`src/index.css`)

Workbench values:

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F5F6FB` | `#07081A` | Window canvas |
| `--surface` | `#FFFFFF` | `#11132B` | Cards, rail, dialogs |
| `--surface-2` | `#EFF0F8` | `#171A37` | Wells, code, skeletons |
| `--surface-hover` | `#E9EBF7` | `#1E2244` | Hover fill |
| `--border` / `--border-strong` | `#E2E4F0` / `#C9CDE2` | `#242850` / `#363C6C` | Dividers / control outlines |
| `--card-border` | white 70% | white 7% | Card edge |
| `--fg` | `#13142E` | `#ECEEFE` | Text |
| `--muted` | `#545A78` | `#A4A9D0` | Secondary text |
| `--accent` (+`-hover`, `-fg`) | `#6D28D9` / `#FFFFFF` | `#A78BFA` / `#140A32` | Active, links, focus, solid primary |
| `--warn` (+`-hover`, `-fg`) | `#B43C0A` / `#FFFFFF` | `#FB923C` / `#1C0A02` | Updates only |
| `--danger` | `#B91C1C` | `#F87171` | Destructive, failures |
| `--info` | `#3B5B7A` | `#93B4D4` | Managed, neutral info |
| `--nav-active` / `-fg` | `#EDE7FD` / `#5B21B6` | `#241D4F` / `#C4B5FD` | Active rail item |
| `--card-shadow` | soft violet-tinted | deep black | Cards |

Workbench-only style tokens, read by the `[data-palette="workbench"]` rules in `src/index.css`:

| Token | Light | Dark | Use |
|---|---|---|---|
| `--accent-grad` | `#7C3AED` → `#5B4BE0` → `#0F766E` | `#C4B5FD` → `#A78BFA` → `#5EEAD4` | Primary buttons (`.btn-primary`), 135° |
| `--accent-glow` | violet, 45% | lavender, 45% | Primary button shadow |
| `--veil` | black 12% | white 16% | Laid over the gradient on hover; keeps or raises text contrast |
| `--glass` | 78% | 72% | Card opacity (`.card`) |
| `--glow` | teal / violet / pink, 8–18% | teal / violet / pink, 10–26% | Canvas background |

## Type

- **UI:** Geist, 14px base, 13px in dense rows, 11px uppercase for section labels (tracking 0.06em). Applies to every palette.
- **Code, versions, ids, paths, token counts:** JetBrains Mono, 11–12px.
- Headings are semibold with slight negative tracking. Page title 18px.

## Shape and spacing

- Radius: cards 16px (`rounded-2xl`), controls 8px (`rounded-lg`), chips fully rounded.
- Page gutter 20px. Gaps between cards 12px. Card padding 16px (lists use 16px side padding per row).
- Rail 80px: icon (20px) above an 11px label. The active item uses the nav-active fill. Rail items are screens only; a filtered view of a screen (such as Favorites) is a filter, not a rail item. The bottom group is the app version (click to check for app updates; an accent "Update" when one is found), the mode toggle and Settings.

## Layout

```
┌────┬──────────────────────────────────────────────────────────────┐
│Rail│ Page title · status            [search]  [Check updates] [Review]│
│    │ (banners: rounded strips, 20px gutter)                       │
│ OV │ [All|Plugins|Skills] [★ Fav] [Status▾] [Source▾] [More▾]     │
│ LIB│ ┌────────────── list card ───────────┐ ┌── details card ──┐ │
│ DIS│ │ header row (sticky)                │ │ ┃ drag edge      │ │
│ CU │ │ rows…                  ⇆ scrolls   │ │                  │ │
│ MCP│ │                                    │ │                  │ │
│    │ └────────────────────────────────────┘ └──────────────────┘ │
│ ☾ ⚙│ ┌─ bottom panel: [Activity] [Log ①] · summary … controls ⌄ ┐ │
└────┴──────────────────────────────────────────────────────────────┘
```

- Filters sit in a bar of pills and menus above the list by default (`FilterBar.tsx`): the type segments, a **Favorites** toggle (star, count; `aria-pressed`, styled like an active menu when on), then Status, Source and More filters. **Settings → Appearance → Filters** moves them to a 216px column of checkboxes on the canvas beside the list (`FilterSidebar.tsx`). Both read the same filters.
- The details card is 380px by default. Its left edge is a separator: drag it, or focus it and use the arrow keys (Shift for bigger steps), Home and End. It stays between 320 and 720px and is remembered.
- Below 1240px wide, the details card overlays the list instead of sitting beside it.
- The bottom panel (`BottomPanel.tsx`) is a card along the bottom with a tab strip that always shows: **Activity** (the job queue, with its counts and batch progress beside the tabs) and **Log**. Closed, only the strip takes room. Open, it floats over the screen (z-30, stronger border, `shadow-2xl`), so the page above keeps its height. Its top edge is a separator: drag it to resize, below half of the 140px minimum to close, up from the strip to open; arrow keys (Shift for bigger steps), Home closes, End is the tallest, Enter toggles. Ctrl/⌘+J and the chevron toggle it, Escape inside it closes it, and it reopens at its last height. Starting jobs opens it on Activity. The selected tab has a 2px accent underline while open. A danger-tinted count with an icon on **Log** counts errors newer than the last one seen there. Open, Activity shows Stop and Clear finished; Log shows Problems only (`aria-pressed`), Copy recent log and Open logs folder.
- Log rows: the time in mono, the area with a level icon (info muted, warning in the text colour, error in danger), then the message; commands (`$ …`) in mono. Rows group under a sticky day header.
- Settings: a 176px section nav on the canvas (General, Appearance, Updates, Project folders, About; the current one uses the nav-active fill) beside one section at a time, as a 15px title over one card of rows.
- Library list: Name, Status and the row actions always show. The Columns button at the end of the header picks the rest (Type, Source, Version, Cost, Uses, Last used, Updated, Installed; default Type, Version, Uses, Last used, Updated). Picked columns always show: when they don't fit, the list scrolls sideways under a sticky header. The checkbox column appears only while something is selected (Ctrl/⌘-click, Shift-click for a range, Space, Ctrl+A or **Select** in the right-click menu). A star after the name stars the item: always shown (accent, filled) when starred, otherwise on row hover or for the current row. The details header and the right-click menu star it too.
- Discover: a filter column on the canvas like the Library's side filters (216px, `Group` from `FilterSidebar.tsx`): **All**, **New** and **Hidden** as radio rows with counts, then Category (each with its icon, biggest first by the whole catalog so the order stays put, 8 shown, "No category" last) and Marketplace (when there are two or more) as checkboxes with counts. Then one list card: a header with the count, a hint and a **Sort** menu (Name, or Lightest first: by context cost, unknown last), a sticky column header, and one 44px row per plugin. The rows are subgrids of the list, so every column lines up and Install always fits at the minimum window: the name (opens the review; its tooltip has marketplace · category · author) with a **New** badge (nav-active fill); the category (its icon and name, muted; only when the list is 56rem or wider); the description on one truncated line; Tokens (≈ the estimate, or – when unknown); Runs (icon-only info flags for hooks, MCP servers and allowed tools, each with its tooltip, or "Unknown" with a help icon; scripts are not flagged on rows, as they usually run behind a permission prompt); a Hide icon button (on row hover or focus; in **Hidden** it shows always and shows the plugin again); and a quiet ghost Install button that also opens the review. New means listed since Discover last read the marketplaces; the label stays until Kitkeeper restarts. The review dialog leads with a facts box: what runs without asking (info chips, then a muted **Has scripts** chip) and the context cost on the right; then the description cut to three lines with **More**, then the contents. The restart note sits in the footer beside Cancel and Install (`primary`). A plugin whose files are on GitHub is read from there when its review opens (its .md and .json files, once per launch; its row then shows the cost and flags too), with a spinner while it reads and the error with **Try again** when it fails. The toolbar search filters Discover while it is open, by name, description, category, author, marketplace, keywords and skill names, name matches first.
- MCP: a filter column like Discover's (216px): **All** and **Problems** as radio rows with counts, then Status, Source (Plugins, Yours, claude.ai) and Scope (User, Local, Project, with hints) as checkboxes with counts. Then one list card: a header with the summary (counts per state, `aria-live`), when it was checked and **Check servers**, and one row per server, worst state first. A row: the name in mono; under it the source (the plugin as a link to its Library row, "claude.ai connector", or "Yours · scope, folder" with the full folder as a tooltip), the host or program and transport in mono, the uses in 30 days and last use; the state chip, then a **…** icon button (`aria-haspopup="menu"`; right-click opens the same menu). The menu: Remove server (yours, danger) or Show plugin in Library and Turn off the plugin (a plugin's); both open a confirm dialog, Remove shows the `claude mcp remove` command and errors inside the dialog. Connectors have no menu. The toolbar search filters the rows (name, plugin, host or program, folder), with a Clear search card when nothing matches. The last report is kept between launches and shown at once while the screen checks again; before any report, the servers read from `.claude.json` and the enabled plugins are listed with a muted **Checking** chip whose icon spins (it stops under reduced motion). A problem row gets a line under it: the sign-in command in a mono box with Copy (Needs sign-in), a sentence on what to do (Pending approval, Not configured), the reason, and **Check again** (one server through `claude mcp get`, in its folder).
- Clean Up (layout A, picked from mockups over a filter column): a **summary card** on top (tokens to free, sections to look at, one chip per non-empty section that scrolls to and focuses it), then the sections with something in them: **Unused plugins**, **Unused skills** (standalone skills that load in every session; Uninstall only), **MCP servers waiting for sign-in**, Plugins with hooks, Moved, **Removed** (one row per repo and commit that folds open; a single skill stays a plain row). Actionable lists use checkboxes, Select all and one header action with the count; Unused lists show the 10 costliest, then Show more. Items installed under 30 days ago aren't judged, and a note line under the list counts them. Empty sections become one muted line each in a last card, with the organization's plugins folded into one line (count, tokens, Show).
- Clean Up: **MCP servers waiting for sign-in** after Unused skills, built like Unused plugins: rows of enabled plugins' servers that need sign-in and weren't used in 30 days, the plugin's own uses, Copy sign-in, and checkboxes to turn the plugins off.
- Clean Up token amounts (picked from mockups over a right-hand number column and bars): an item's estimated tokens per session is a chip at the start of its detail line (outlined in `border-strong`, gauge icon, mono 11px in the text colour, never the accent or orange); the rest of the line stays muted. A section's total in its description is mono and medium in the text colour. The organization line gets the same chip.
- Overview: a row of number tiles (150px minimum, one row from the minimum window up): Updates, MCP servers, Skill health, Changed upstream, Unused. A tile with something to act on is a button with a chevron that opens it; all-good tiles are plain. Updates and Changed upstream show "Checking…" until the first check since the scan. Below, the two chart tiles (Context per session, Most used) in a 340px-minimum grid. Only the toolbar carries the orange Review button.
- Minimum window 960×600.

## Components

- **Buttons:** `primary` (accent; the violet-to-teal gradient on Workbench), `update` (orange, for update actions only), `secondary` (white with an outline), `ghost`, `danger` (outline). Heights 36 and 32. Labels have no trailing "…", even when a confirm dialog follows; "…" is only for work in progress ("Checking…") and placeholders.
- **Status chip:** icon + label, tinted background, 1px tinted border.
- **Charts:** inline SVG sparklines and bars in `--accent`. Each has a text alternative such as "41 uses in the last 30 days". Ranked bars (`RankedBars` in `Overview.tsx`): one series, so no legend; largest first; 10px bars, square at the baseline and 4px-rounded at the tip; the value at the tip in muted text, never the accent; hover or focus shows a small card with the value first and the detail after, which is also the row's description. A name that appears twice in one chart (a plugin and a skill) gets its type after it in muted text. A row opens its item. The 30-day trend (`Trend` in `Overview.tsx`): one bar a day, 56px tall, start, middle and end dates under it; hovering a day, or focusing the chart and pressing the arrow keys, dims the other days and prints that day's uses in a polite live line below.
- **README:** the details panel renders SKILL.md and README.md as GitHub-flavoured Markdown (`ReadmeView.tsx`, `.readme` in `index.css`): headings, tables, code, quotes, images and videos, all in the theme's tokens. DOMPurify strips scripts, handlers, forms and iframes. Links never navigate the window; https links open in the browser. Relative images load from the README's own folder.
- **Dialogs:** a card on a tinted scrim. Focus is trapped and returns to where it was. Escape closes.

## Motion

150–200ms colour and opacity transitions only. Nothing moves on hover. `prefers-reduced-motion` turns transitions off.

## Anti-patterns

- Orange anywhere that isn't about an update.
- Colour-only status, or icon-only buttons without `aria-label`.
- Raw hex in components.
- Shadows in dark mode instead of borders.
- Glow, gradients or glass outside Workbench's own rules, or on text.
