# Themes: design note

Jira Masala has five themes: **Original** (the app's own look, with Light, Dark and System) and four illustrated ones, **Sweet Shop**, **Garden Journal**, **Scrapbook Archive** and **Creative Studio**. A theme changes colours, fonts and artwork only. It never changes layout, behaviour or text, and Original must look exactly as it does without the theme system.

## 1. How themes work

- **Registry:** `src/lib/themes.ts` lists every theme: id, name, description, the five picker swatches, its fixed colour mode (`light` or `dark`; `null` for Original, which follows Light/Dark/System) and `ready`. A theme with `ready: false` shows as "Coming soon" and cannot be chosen.
- **No flash on load:** `themeBootScript()` runs inline in `<head>` before the first paint. It reads `jm-theme` and `jm-decor` from `localStorage` and sets `data-theme` and `data-decor` on `<html>`. An unknown or unfinished theme falls back to Original. The choice is saved per browser.
- **State:** `src/components/themes/theme-context.tsx` (`AppThemeProvider`, `useAppTheme()`). The picker is `theme-picker.tsx`, opened from "Themes" in the sidebar and the account menu. Switching uses a short View Transitions crossfade where the browser supports it.
- **CSS:**
  - `src/styles/themes/<id>.css` defines a theme's variables (the same HSL tokens Original uses, such as `--background`, `--primary`, `--border` and `--ring`, plus sidebar, badge, status and font tokens), and its decoration.
  - `src/styles/themes/shared.css` applies those tokens to the app for every illustrated theme.
  - Every selector starts with `:root[data-theme…]` and excludes Original, so Original is untouched.
- **Styling hooks:** components carry data attributes the CSS can target without changing Original, for example `data-variant` and `data-size` on buttons, `data-priority`, `data-status` and `data-due` on badges, `data-kanban-column` and `data-story-card` on the board, and `data-sidebar` on the sidebar.
- **Dark mode:** Tailwind's `dark:` variant applies to Original in dark mode and to Scrapbook Archive, the one dark theme (see `tailwind.config.ts`).
- **Fonts:** `src/lib/theme-fonts.ts` loads each theme's fonts with `next/font` and `preload: false`. They are used only inside that theme's selectors, so Original downloads none of them.
- **Artwork:** `src/components/themes/theme-art.tsx` places artwork in a few slots (page header, sidebar foot, empty states, sign-in page and the small "done" moment when a story moves to Done). Each theme's art is in `art/<id>.tsx` and loads only while that theme is active. Decoration can be set to Full, Minimal (empty states, sign-in and the done moment only) or Off.

## 2. How to add a theme

1. Add the id to `THEME_IDS` and an entry to `THEMES` in `src/lib/themes.ts`, with `ready: false` while you work.
2. Create `src/styles/themes/<id>.css` with every token the other theme files define, on both `:root[data-theme="<id>"]` and `[data-theme-scope="<id>"]` (used by the picker previews), and import it in the root layout next to the others.
3. Add its fonts to `src/lib/theme-fonts.ts`, if it has its own.
4. Add its artwork in `src/components/themes/art/<id>.tsx` and its preview in `art/previews.tsx`.
5. Check the palette against the rules in sections 3 and 4, then set `ready: true`.
6. Add the theme to the theme tests in `tests/e2e/themes.spec.ts`.

## 3. Palettes and contrast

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

**Priority and status:** priorities (Urgent, High, Medium, Low) map directly to the badge colours. Statuses get their own tones in each theme and always keep their text labels.

**Contrast:** checked by calculation against WCAG 2.1. All text pairs reach at least 4.5:1, and input borders and focus rings at least 3:1.

## 4. Accessibility rules

Every theme must:

- keep text at 4.5:1 contrast or more, and borders of inputs, focus rings and other controls at 3:1 or more, on every surface they appear on;
- keep a clearly visible keyboard focus ring;
- never use colour alone to carry meaning: priorities, statuses and due dates keep their text labels;
- keep artwork decorative: hidden from screen readers (`aria-hidden`), never covering content or controls, and never needed to understand the page;
- stop animations when the user prefers reduced motion;
- never move or resize content, so text never crosses a box border at any screen width;
- leave the draggable Kanban card itself untransformed, so drag and drop keeps working (style the inner `data-story-card` instead).

## 5. Limits

- Tested in Chromium only; other browsers switch themes without the crossfade.
- Contrast was checked by calculation, not with an automated accessibility scanner.
