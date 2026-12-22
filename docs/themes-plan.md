# Artistic themes: plan, brief and decisions

**Re-read this file at the start of every phase.** The chat may be compacted, and this file is the durable source of truth.

- **Branch:** `feature/artistic-themes`, from `improve/intelligence-and-quality` at `7afb03f`.
- **Not allowed until asked:** commit, push.
- **Not allowed at all:** merge, deploy.

## 0. Status tracker

| Phase | Status |
|---|---|
| 1. Theme system and picker; Original verified unchanged | **done** (2026-12-22) |
| 2. Sweet Shop, finished across the app | **done** (2026-12-22) |
| 3. Garden Journal | **done** (2026-12-22) |
| 4. Scrapbook Archive | **done** (2026-12-22) |
| 5. Creative Studio | **done** (2026-12-22) |
| 6. Final polish and full check | **done**; the app is running locally against the emulator (2026-12-22) |

## 1. User's answers to the Step 1 plan (approved 2026-12-22)

1. **Images:** four were attached (candy cart, stationery shop, paper archive, UGC portfolio). Mood only: do not copy their layouts, logos, photos, text or characters.
2. **Settings:** put "Themes…" in the **account menu**. Leave workspace settings alone.
3. **Storage:** `localStorage` only for now. No Appwrite sync.
4. **Contrast:** approved both sidebar-only muted-text fixes:
   - Garden Journal: **#5A6650**
   - Creative Studio: **#D8D4CC**

**Extra requirements in the approval message:**
- **Dark mode must not leak.** If Dark is saved and a light theme is picked, no `.dark` variables may leak through. Test all four themes with both Light and Dark saved.
- **`color-scheme`:** if the theme provider sets it inline on `<html>`, each theme's own `color-scheme` must still win.
- **Portals:** dialogs, dropdowns, toasts and the mobile drawer must pick up the theme.
- **At the Sweet Shop stop:**
  - list every hard-coded colour that still looks out of place, with its file and screen;
  - fix the ones on the main screens before showing it;
  - show screenshots of the dashboard, Kanban, calendar, a task form, an empty state and the theme picker, at 375 and 1440 px.
- **Scope of this round:** build step 1, then Sweet Shop, then STOP. Don't start Garden Journal. Don't commit or push.

**Mood notes from the images** (for mood only, nothing copied):
- **Candy cart:** cream grid paper, a scalloped pink header band, deep cherry red, a hand-drawn circle around a date, small candy doodles scattered in margins, handwritten asides, and a tidy serif display face.
- **Stationery shop:** sage and cream, folder tabs, stamps and pressed flowers, ink sketches, and soft paper.
- **Paper archive:** near-black ground, cut-paper objects with shadows, Polaroid frames, red string, and a condensed serif display face.
- **UGC portfolio:** periwinkle and butter colour blocks, a heavy condensed grotesque, numbered steps, dashed connectors, and flat icons.

## 2. Approved implementation plan

**What the inspection found:**
- **Stack:** Next 15.5 App Router, React 19, Tailwind 3.4, shadcn HSL variables in `src/app/globals.css` (`:root` plus `.dark`).
- **Light/Dark:** next-themes with `attribute="class"`, default light, and a Light/Dark/System choice in the account menu.
- **Components:** Radix portals (dialog, sheet, dropdown, select, popover), Vaul drawer, Sonner toasts, lucide icons.
- **Libraries:** drag and drop is `@hello-pangea/dnd`; charts are recharts; the calendar is react-big-calendar.
- **Hard-coded colours:** 314 palette classes and 12 hex values. The primary button is a blue gradient rather than `--primary`.

**Theme system:**
- **Attributes:** `data-theme` and `data-decor` on `<html>`, set before first paint by an inline script. The `localStorage` key is `jm-theme`, plus `jm-decor`. Invalid values fall back to `original` / `full`.
- **Theme files:** one CSS file per theme in `src/styles/themes/`, overriding the existing variables. The typed config is `src/lib/themes.ts`.
- **New tokens:** added only where a hard-coded colour must change. Each token's Original value equals what it replaces.
- **Dark mode:** applies only in Original (and Scrapbook Archive is always dark). The Tailwind `dark:` variant is rewritten to match that.
- **Fonts:** next/font with `preload: false`, used only inside the theme's selectors, so the files load only when the theme is active.
- **Art:** loaded with `next/dynamic` per theme.
- **Switching:** no reload, with a crossfade under 300 ms that is disabled under reduced motion.

**Picker:**
- A Themes button at the bottom of the sidebar, which the mobile sheet reuses.
- It opens a Sheet on desktop and a Vaul drawer on mobile.
- Cards hold a code-built miniature, five swatches and an Active mark.
- Also: Back to Original, Decorations (Full / Minimal / Off), and keyboard and screen-reader support.
- "Themes…" also goes in the account menu.

**Risks:**
- untokenised secondary panels;
- the dark-variant rewrite;
- drag and drop (no transforms on draggables or their wrappers);
- Google font fetching at build time;
- calendar styling.

## 3. Palettes (final, with approved contrast fixes)

| Token | Sweet Shop | Garden Journal | Scrapbook Archive (dark) | Creative Studio |
|---|---|---|---|---|
| Background | #FFF8EE | #F6F1E6 | #171614 | #FBF3DC |
| Card | #FFFFFF | #FFFDF7 | #23211E | #FFFDF5 |
| Sidebar | #FFD6E0 | #DDE5CC | #1D1B19 | #4A5A8C |
| Sidebar text | (text) | (text) | (text) | #FBF3DC |
| Sidebar muted | (muted) | **#5A6650** | (muted) | **#D8D4CC** |
| Sidebar focus | (focus) | (focus) | (focus) | #FBF3DC |
| Text | #4A0E1C | #2F3A2A | #F3EAD7 | #1F2747 |
| Muted text | #8A4A58 | #5F6B54 | #B5AB98 | #555F82 |
| Primary / on-primary | #C4213A / #FFFFFF | #4F6B3F / #FFFFFF | #E8705A / #1B1210 | #4A5A8C / #FFFFFF |
| Accent | n/a | n/a | n/a | butter #F5D97A |
| Border | #F2B8C6 | #D3CDB8 | #3D3933 | #D9CDA4 |
| Input border | #B5697A | #7E8570 | #857C6D | #7A7F96 |
| Focus ring | #5B5BD6 | #A8456B | #F0D77B | #B5461F |
| Badge: urgent (background / text) | #FFD9D6 / #A3152B | #F6D5D3 / #8E2F35 | #4A201C / #FFB4A6 | #F8D3C8 / #96290F |
| Badge: high | #FFE1C7 / #8A3F0A | #F3DDC0 / #7A4515 | #47301A / #F7C48B | #FADDB0 / #7D4300 |
| Badge: medium | #FFF0B8 / #6E5200 | #EFE6B4 / #5E5212 | #403A1C / #F0D77B | #F5E08F / #5C4A00 |
| Badge: low | #DDE0FF / #3D3FA0 | #D6E4EC / #2E5468 | #2A3344 / #B4C8EE | #D7DFF3 / #33447A |
| Headings | Fraunces | Newsreader | Instrument Serif | Bricolage Grotesque (heavy, tight) |
| Body | DM Sans | Figtree | Instrument Sans | Work Sans |
| Accent font | Gochi Hand | Caveat | Reenie Beanie | none |

**Priority mapping:** the app's priorities are URGENT / HIGH / MEDIUM / LOW, so they map directly. Statuses (BACKLOG, TODO, IN_PROGRESS, IN_REVIEW, DONE) are given tones within each theme, and always keep their text labels.

**Contrast check:** run with a Python WCAG script on 2026-12-22. All text pairs reach 4.5:1 or more, and all input borders and focus rings reach 3:1 or more, after the two approved fixes.

## 4. The user's full original brief (verbatim)

> # Jira Masala: optional artistic themes
>
> Add four optional, hand-crafted visual themes to this project. My current UI stays the default. Users who never open the theme picker must see no change except the new Themes button.
>
> I attached four images: a candy cart, a stationery shop, a paper archive and a UGC portfolio. Use them for mood only. Do not copy their layouts, logos, photos, text or characters. If you can't see them, tell me before designing.
>
> ## Hard rules
> - Do not redesign, move or remove existing features, pages or navigation.
> - Do not change business logic, API routes, auth, permissions or the database schema.
> - Themes change color, type, borders, shape, texture, decoration and motion. Layout stays the same.
> - "Original" must look exactly as it does today, including its light/dark mode if there is one.
> - Use libraries already installed. Ask me before adding any dependency.
> - Work on a new git branch. Don't commit or push unless I ask.
> - Leave any uncommitted work of mine alone.
>
> ## Step 1: Inspect, plan, then STOP
> Read the real code before deciding anything. Don't edit files in this step. Find:
> - Framework, router, Tailwind version, global CSS, existing CSS variables
> - UI component library, icons, fonts, animation and drag-and-drop libraries
> - Any current theme or dark-mode provider
> - Sidebar (desktop and mobile), settings, dashboard, projects, tasks, Kanban, calendar, analytics, auth pages, modals, dropdowns, toasts
> - Hardcoded colors: hex values, `bg-white`, `text-gray-*`, inline styles, chart colors
> - Components rendered in portals, which may miss theme styles
>
> Then give me a short plan: what you found, the files you will change, the risks and the build order. Wait for my approval.
>
> ## Step 2: Theme system
> - Put a `data-theme` attribute on `<html>`: `original`, `sweet-shop`, `garden-journal`, `scrapbook-archive`, `creative-studio`.
> - Extend the CSS variables the project already uses. Don't build a second competing token system.
> - Keep each theme in its own file, plus one typed config for names, descriptions and swatches.
> - Replace hardcoded colors with tokens only where needed. Each token's Original value must equal the color it replaces.
> - Save the choice per user in the browser. If a user-preferences field already exists, tell me and suggest using it.
> - Apply the saved theme before first paint, so there is no flash or hydration error.
> - Switch without a page reload. Fall back to Original if the saved value is invalid.
> - If dark mode exists, keep it for Original. Each new theme has one fixed mode: Scrapbook Archive is dark, the others are light.
> - Load a theme's fonts and artwork only when that theme is active.
>
> ## Step 3: Theme picker
> Add a small "Themes" button with a palette icon near the bottom of the existing sidebar, matching its current style. It opens a side panel, or a bottom sheet on mobile. If Settings exists, add the same picker under Settings → Appearance.
>
> Each theme gets a card with:
> - A miniature of the real app in that theme: sidebar, two task cards, a button and one doodle. Build it in code, not as a screenshot.
> - Name, one-line description, five color swatches and a clear "Active" mark
>
> Clicking a card applies the theme at once. Include "Back to Original" and a "Decorations: Full / Minimal / Off" control. Support keyboard and screen readers.
>
> ## Step 4: The themes
>
> ### Sweet Shop
> Mood: an old-fashioned sweet-shop counter, playful but tidy.
> - Background #FFF8EE, card #FFFFFF, sidebar #FFD6E0
> - Text #4A0E1C, muted #8A4A58
> - Primary #C4213A with white text
> - Border #F2B8C6, input border #B5697A, focus #5B5BD6
> - Badges (background/text): urgent #FFD9D6/#A3152B, high #FFE1C7/#8A3F0A, medium #FFF0B8/#6E5200, low #DDE0FF/#3D3FA0
> - Fonts: Fraunces headings, DM Sans body, Gochi Hand accents
> - Details: faint pink grid paper, scalloped header edge, pill buttons, active nav item shaped like a candy wrapper, today's calendar date circled by hand
> - Doodles: cherries, ribbon bows, wrapped sweets, a jar, a price tag
> - Motion: a small, soft bounce
>
> ### Garden Journal
> Mood: a gardener's notebook, calm and elegant.
> - Background #F6F1E6, card #FFFDF7, sidebar #DDE5CC
> - Text #2F3A2A, muted #5F6B54
> - Primary #4F6B3F with white text
> - Border #D3CDB8, input border #7E8570, focus #A8456B
> - Badges: urgent #F6D5D3/#8E2F35, high #F3DDC0/#7A4515, medium #EFE6B4/#5E5212, low #D6E4EC/#2E5468
> - Fonts: Newsreader headings, Figtree body, Caveat accents
> - Details: soft paper grain, folder-tab navigation, slightly uneven card corners, pressed flowers in empty corners
> - Doodles: sprigs, tulips, seed packets, a watering can, a snail
> - Motion: slow sway, and stems that draw themselves once
>
> ### Scrapbook Archive
> Mood: a box of kept things under a desk lamp, nostalgic and cinematic.
> - Background #171614, card #23211E, sidebar #1D1B19
> - Text #F3EAD7, muted #B5AB98
> - Primary #E8705A with #1B1210 text
> - Border #3D3933, input border #857C6D, focus #F0D77B
> - Badges: urgent #4A201C/#FFB4A6, high #47301A/#F7C48B, medium #403A1C/#F0D77B, low #2A3344/#B4C8EE
> - Fonts: Instrument Serif headings, Instrument Sans body, Reenie Beanie accents
> - Details: project cards framed like Polaroids, ticket-stub edges on dashboard cards, taped modals, a thin red string as a divider
> - Doodles: postage stamps, tape, ticket stubs, paper stars, an envelope, a button
> - Motion: paper settling into place
>
> ### Creative Studio
> Mood: a design studio wall, confident and graphic.
> - Background #FBF3DC, card #FFFDF5, sidebar #4A5A8C
> - Sidebar text and focus ring #FBF3DC
> - Text #1F2747, muted #555F82
> - Primary #4A5A8C with white text, butter accent #F5D97A
> - Border #D9CDA4, input border #7A7F96, focus #B5461F
> - Badges: urgent #F8D3C8/#96290F, high #FADDB0/#7D4300, medium #F5E08F/#5C4A00, low #D7DFF3/#33447A
> - Fonts: Bricolage Grotesque headings, heavy and tight; Work Sans body; no handwriting
> - Details: square corners, 2px outlines, flat color blocks, oversized page titles, numbered Kanban columns
> - Doodles: asterisks, arcs, dashed arrows, registration marks, scissors
> - Motion: crisp slides, no bounce
>
> If my priority or status names differ, map these badge colors to mine. Every status and priority keeps a text label.
>
> ## Step 5: Artwork quality
> This matters most to me. It should look like one illustrator drew each theme.
> - Draw original inline SVGs, about 6 to 8 per theme, in one reusable component set.
> - Give each theme its own drawing style:
>   - Sweet Shop: thick wobbly outline with the color fill slightly off-register
>   - Garden Journal: fine ink lines with soft wash fills
>   - Scrapbook Archive: cut-paper shapes with cream edges and small shadows
>   - Creative Studio: flat geometric shapes with no outline
> - Use uneven curves and small imperfections. Avoid perfect circles and mirrored halves, except in Creative Studio.
> - Draw one larger scene per theme for empty states, such as an open candy jar for "No tasks yet".
> - Place art with intention: page-header corners, empty states, the sidebar foot, login and the theme picker. Use at most three pieces per screen.
> - Never put doodles behind text, over controls, or inside dense tables and task lists.
>
> Avoid:
> - Purple-blue gradients, glassmorphism, glowing blobs and floating particles
> - Emoji or stock icons used as doodles
> - The same card with only its colors swapped between themes
> - Random rotation on everything, or sparkles everywhere
> - Handwriting fonts for body text, buttons, forms or data
>
> Test: in a grayscale screenshot, I should still be able to tell the four themes apart by shape, type and texture.
>
> ## Step 6: Animation
> - Buttons: a small press response, 120–180ms
> - Task cards: a gentle lift on hover
> - Theme change: a soft crossfade under 300ms
> - Doodles: one short entrance; at most one slow idle movement per screen
> - Empty states: one small story, such as a sweet dropping into the jar
> - Completing a task: a tiny themed moment under 700ms, such as a stamp landing or a flower opening
> - Animate only transform and opacity, except for one-time SVG line drawing.
> - Turn off non-essential motion under `prefers-reduced-motion`.
> - Do not add transforms to Kanban drag elements or their wrappers, because they can break drag positioning. Style an inner element instead.
>
> ## Build order
> 1. Theme system and picker, with Original verified unchanged
> 2. Sweet Shop, fully finished across the app. STOP and show me before continuing.
> 3. Garden Journal
> 4. Scrapbook Archive
> 5. Creative Studio
> 6. Final polish and full check
>
> ## Check after every phase
> - Run the project's existing lint, type check, tests and build. Report real results, including failures that existed before.
> - Open the app and take screenshots at 375, 768 and 1440px wide. Look at them critically and fix what looks generic, crowded or broken.
> - Compare Original with "before" screenshots taken ahead of your first edit.
> - Test drag-and-drop, forms, modals, dropdowns, toasts, charts and the mobile sidebar in each finished theme.
> - Text contrast is at least 4.5:1. Input borders and focus rings are at least 3:1.
> - Refresh, log out and log back in: the theme persists with no flash.
> - If you couldn't test something, say so plainly.
>
> Start with Step 1 now. Read the code, give me the plan, and wait for my approval.

## 5. Progress log

- 2026-12-22: branch created; this file written before any app code.
- 2026-12-22: phases 1 and 2 built. Stopped for review. Nothing committed or pushed.
- 2026-12-22: the user asked for all four themes plus Settings → Appearance → Themes, and for the app to run locally.
  - Built Garden Journal, Scrapbook Archive and Creative Studio, and added the Appearance section to the settings page. The account menu and sidebar entries stay.
  - No `.env` exists, so the local run uses the in-memory Appwrite emulator, with a demo login (see the final report). No production Appwrite was touched.
  - Checks: tsc 0 errors; lint clean; Vitest 277/277; build OK; Playwright 85/85 (16 theme tests); audit 0.

## 6. How it is built (for the next phases)

**Theme system:**
- **Config:** `src/lib/themes.ts` holds ids, names, descriptions, swatches, mode and `ready`, plus the pre-paint script `themeBootScript()`.
  - Unfinished themes have `ready: false`. They show as "Coming soon", and a saved value for one falls back to Original.
  - **To ship a theme:** set `ready: true`, add its CSS file, its fonts, its art module and its preview doodle.
- **State:** `src/components/themes/theme-context.tsx`, using `AppThemeProvider` and `useAppTheme()`. Storage keys are `jm-theme` and `jm-decor`.
  - Switching uses a View Transitions crossfade (240 ms), and is skipped under reduced motion.
- **Root layout:** an inline boot script in `<head>`, the font variables on `<html>`, the provider, and `<ThemePicker/>`.
- **Dark mode:**
  - The Tailwind `darkMode` variant is `&:is(.dark:where(:not([data-theme]),[data-theme="original"]) *, [data-theme="scrapbook-archive"] *)`, with specificity (0,1,0), unchanged.
  - Original's `.dark` variables are guarded the same way in `globals.css`.
  - Each theme sets `color-scheme` with `!important`, to beat next-themes' inline style.
- **CSS:**
  - `src/styles/themes/shared.css` holds rules for every artistic theme, using tokens.
  - `src/styles/themes/<id>.css` holds a theme's variables, decoration and miniature styles.
  - Every selector starts with `:root[data-theme…]`, so Original is untouched.
- **Styling hooks** (data attributes only; no visual change in Original):
  - `data-variant` / `data-size` on Button and Badge;
  - `data-priority`, `data-due`, `data-status`, `data-status-icon`, `data-count`;
  - `data-kanban-column`, `data-kanban-header`, `data-story-card` (the inner card, never the draggable);
  - `data-sidebar`, `data-page-header`, `data-auth-shell`, `data-active`;
  - `data-health-text`, `data-health-chip`, `data-severity`.
- **Leftover hard-coded colours** in themes are mapped onto tokens in `shared.css`: `bg-white`, `bg-neutral-*`, `text-neutral-*`, `bg-blue-600`, `text-blue-*`, `border-neutral-*`, and similar.
- **Fonts:** `src/lib/theme-fonts.ts`, using next/font with `preload: false`, referenced only inside a theme's selectors.
- **Art:**
  - `src/components/themes/theme-art.tsx`. The slots are `header`, `sidebar-foot`, `empty`, `login` and `celebrate`.
  - A theme's art is a dynamic chunk, loaded only while that theme is active.
  - Minimal keeps `empty`, `login` and `celebrate`. Off hides everything.
- **Picker previews:** `art/previews.tsx` is loaded only while the picker is open. Previews use system fallback fonts, so opening the picker downloads no theme fonts.
- **Done moment:** `celebrate.tsx` fires on a Kanban drop into Done, and on an update to DONE where the cached previous status wasn't DONE. It is visual only.

## 7. Verification at the Sweet Shop stop (2026-12-22)

**Automated checks:**

| Check | Result |
|---|---|
| tsc | 0 errors |
| ESLint | clean |
| Vitest | 277/277 (5 new theme tests) |
| `npm run build` | OK |
| Playwright | **82/82** (69 existing + 13 new in `tests/e2e/themes.spec.ts`) |
| `npm audit --omit=dev` | 0 vulnerabilities |

**Original:**
- Pixel-diffed against "before" screenshots of commit `7afb03f` at 375, 768 and 1440 px, in Light and Dark.
- The only differences:
  - the Themes button at the sidebar's foot;
  - the "Themes…" menu item;
  - the picker itself;
  - random invite IDs;
  - a 1 px drawer settle at 768 px in one task-form shot (same layout).

**Sweet Shop:**
- With Light saved and with Dark saved, the screens are identical apart from animation frames and IDs, so no dark leak.

**The E2E tests cover:**
- the default theme;
- applying a theme without a reload, plus the Active mark and the saved value;
- keyboard use of the picker;
- no flash (the theme is set before `<body>` exists);
- invalid saved values;
- Dark saved under a light theme (variables, utilities, color-scheme);
- Original's Light and Dark;
- persistence across refresh, logout and login;
- portals (menu, dialog, toast, mobile drawer);
- Kanban drag and drop, with the draggable never transformed and the done moment appearing;
- Decorations Full, Minimal and Off;
- reduced motion.

**Screenshots** are kept outside the repo, in `~/jira-masala-theme-review/` (`for-review/index.html`).

## 8. Hard-coded colours still not themed (as of the Sweet Shop stop)

| Where (file) | Screen | Notes |
|---|---|---|
| `src/components/logo.tsx` (blue/orange hex) | every screen | Brand mark; left unchanged on purpose. **Needs the user's decision.** |
| `src/components/analytics-card.tsx` (emerald/red arrows) | Dashboard top cards | Semantic up/down; readable |
| `src/features/ai/components/ai-assistant.tsx`, `story-plan-preview.tsx`, `task-generation-preview.tsx`, `task-update-preview.tsx` (indigo/violet/blue accents, a dark code block) | AI assistant panel and AI review cards | Main blues are mapped; indigo/violet remain. Not screenshot-reviewed |
| `src/features/activities/components/activity-list.tsx` (action-type colours) | Activity | |
| `src/features/insights/components/handover-brief.tsx` | Insights → Handover | |
| `src/features/insights/components/change-impact-preview.tsx` | Story → change impact | |
| `src/features/search/components/global-search.tsx` (green/purple icons) | Search dialog | |
| `src/features/workspaces/components/members-list.tsx` (role badges) | Members | Looks acceptable |
| `src/features/auth/components/sign-up-card.tsx` | Sign-up | Not screenshot-reviewed |
| The Google "G" in "Login with Google" | Sign-in / sign-up | Brand; unchanged on purpose |

**Fixed on the main screens:**
- the primary, secondary and muted buttons;
- status, priority and health badges, and severity chips;
- due dates;
- Kanban column icons and counts;
- calendar today, "+N more", the popup and event edges;
- the dotted separators;
- the workload chart;
- project and workspace avatars;
- the AI button;
- tabs;
- toasts;
- bordered panels without a background.

## 9. Known issues and limits (as of the Sweet Shop stop)

**Pre-existing in Original as well:**
- At 375 px the Kanban page is wider than the screen (1040 px).
- The empty-table message sits off-screen in the wide table, so the empty-state scene isn't visible on phones.

**Not tested:**
- Only Chromium was tested. No Safari or Firefox, and no real devices.
- The View Transitions crossfade works in Chromium-family browsers; other browsers switch instantly.
- Contrast is checked by calculation, not by an automated accessibility scanner (axe isn't installed, and adding it needs approval).

**Limits:**
- The theme is saved per browser, not per account (by decision).

---

## Round 3 (2026-12-22): text inside boxes, Home "today", one theme control

Applies to Original and all four themes.

1. **Text never crosses a box border.**
   - `TaskDate short`: "Dec 24 · Due soon", with the year only when it isn't this year. The full date is in the tooltip and screen-reader text. Used on Kanban cards and in the story table.
   - Kanban card bottom row wraps; the project name shortens first and the badges stay whole.
   - Account menu name and email truncate, with a `title`.
   - Health metric labels wrap; the health grid uses `grid-cols-1` (minmax(0, 1fr)).
   - Home stat strip is a wrapping grid, no sideways scroll. Member name and email truncate.
   - The My Stories date filter is compact and truncates; the filter bar wraps.
   - The table pins the row-actions column (`sticky right-0`), uses narrower name columns and keeps the empty message in view on phones.
   - The dashboard column is `min-w-0`; the Kanban scroller is `relative`, so absolutely positioned sr-only labels can't widen the page.
   - The AI launcher moved from the floating corner into the page header (same label and panel), so it can't cover anything.
2. **Home "today" section** (`features/workspaces/components/today-section.tsx`):
   - a greeting, this week's progress (Mon–Sun), one best next task, up to three more pending and View all;
   - empty and blocked states;
   - ranking in `src/lib/today-plan.ts`, a pure function with unit tests.
3. **One theme control.** The account menu has only "Themes". Light / Dark / System sits in the picker and shows only while Original is active.
