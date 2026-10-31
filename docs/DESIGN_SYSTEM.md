# Design system

The app, the System Design Academy and the coding and lab workspaces share one set of tokens, in
`src/styles.css`. Use these rather than literal values, so light and dark themes and every area stay
consistent.

| Token | Values | Use |
|---|---|---|
| Colour: `--am-bg`, `--am-panel`, `--am-panel-2`, `--am-line`, `--am-ink`, `--am-muted`, `--am-accent` (+ `-ink`, `-soft`), `--am-ok`, `--am-bad`, `--am-warn`, `--am-info` (+ `-soft`) | Light and dark sets | Every surface and text colour. Tailwind's `bg-panel`, `text-muted`, `border-line` and so on map to the same values. |
| Radius: `--am-radius-sm` / `-md` / `-lg` / `-xl` | 6 / 10 / 14 / 20 px | Chips and inputs / buttons and rows / cards and panels / feature surfaces. Tailwind's `rounded-md` / `-lg` / `-xl` / `-2xl` map to these four. |
| Elevation: `--am-shadow-1`, `--am-shadow-2` | Per theme | Resting cards / floating panels and dialogs. |
| Focus: `--am-focus` | Accent | Keyboard focus. A global `:focus-visible` outline (2 px, offset 2 px) applies wherever a component has no focus style of its own. |
| Motion: `--am-ease`, `--am-duration-fast` / `-slow` | 140 / 260 ms | Transitions. The homepage animation is always on, by owner decision. |

## Shared pieces

- **`src/ui/Loading.tsx`**: the one loading state, used for routes, the Dashboard, and opening a workspace or lab. Don't add another plain "Loading…" line.
- **`src/ui/kit.tsx`**: `Button`, `Badge`, `Panel`, `Tabs`, `StatusIcon`.
- **`src/ui/PageHeader.tsx`**: page headings and stat cards.
- **`src/ui/Modal.tsx`**: dialogs, with focus kept inside.
- **Workspace headers**: the coding workspace and the lab share `am-workspace-header`.

## Rules

- **Status colours come from tokens.** Success, failure and warning use `--am-ok`, `--am-bad` and `--am-warn`, never a fixed hex value. A fixed value can't follow dark mode. (The Academy's failure red was fixed this way.)
- **Literal colours are for illustration only**, such as the Academy hero's 3D blocks, or the homepage scene.
- **Every interactive element needs an accessible name.** A label on a plain `div` is ignored by screen readers; use visible or `sr-only` text instead.

## Checks

- **`tests/app/accessibility.test.ts`**: runs axe-core on the homepage, Practice, Settings, Premium and Privacy, with the real providers.
- **`tests/academy/ui.test.ts`**: runs axe-core on the Academy hub and a lesson.
- **What fails a test:** any serious or critical violation, such as a missing name or label, invalid ARIA, or a duplicate id.
- **What isn't covered:** colour contrast needs real layout, so check it in the browser for each theme.
