# Tickln design

Tickln is a quiet, dense, fast work tool for a small team's board. It should feel like a good paper planner
on a warm desk: low noise, fine hairlines, and one colour that means "look here". Tokens live in
`frontend/app/globals.css`; components use CSS modules and only token names, never raw colours.

## Look

- Warm paper surfaces, not white and not grey. Slips sit one step lighter than the board; columns sit one step darker.
- Hairlines (1px `--line`) separate everything. No drop shadows, no gradients, no glass, no blur.
  Popovers and dialogs are separated by a hairline border and a scrim.
- Tasks are compact slips: 3px radius, 8px × 10px padding, one or two lines of title, a meta row beneath.
  They are never large cards.
- No emoji, no decorative illustration, no stat tiles, no greeting banners, no charts that do not show real data.

## Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#f4f0e6` | `#161411` | page background |
| `--surface` | `#fbf9f3` | `#1e1b17` | slips, panels, dialogs |
| `--sunken` | `#eae4d6` | `#25211c` | columns, inputs at rest |
| `--line` / `--line-strong` | `#d8d0be` / `#857b68` | `#393329` / `#7d7566` | hairlines / input and control borders (3:1) |
| `--ink` / `--ink-2` / `--ink-3` | `#1e1a14` / `#5a5345` / `#6a6253` | `#ede7db` / `#b5ada0` / `#978f81` | text, secondary, tertiary (all ≥ 4.5:1) |
| `--accent` | `#b0401a` burnt vermilion | `#f2895e` | focus ring, primary button, selection, urgent |
| `--danger` | `#9a1e14` | `#ff8a80` | errors, destructive confirmations |

Labels have eight colours (red, orange, yellow, green, teal, blue, violet, grey). Each is text on its own tint,
for example `--label-teal-fg` on `--label-teal-bg`, and every pair is at least 4.5:1 in both themes.
Labels are always shown with their name, never colour alone.

## Type

System UI stack for everything (`--font-ui`). A serif (`--font-display`) is used only for the landing headline,
sign-in and invitation headings. Numbers, dates, counts and task numbers use `font-variant-numeric: tabular-nums`.

| Step | Size / line | Used for |
|---|---|---|
| 2xs | 11 / 14 | label chips, column counts |
| xs | 12 / 16 | meta row on slips, timestamps |
| sm | 13 / 18 | slip titles, activity, sidebar items |
| base | 14 / 20 | body, forms, buttons (the reading size) |
| md | 16 / 24 | task panel title |
| lg | 20 / 26 | page headings |
| xl / 2xl | 28 / 34, 40 / 46 | landing and auth only |

## Space, shape, layout

- 4px grid: 4, 8, 12, 16, 20, 24, 32, 40, 48.
- Radius 3px for slips, inputs and buttons; 6px for dialogs; avatars and status dots are round.
- Sidebar 232px (collapses to a 52px rail); top bar 48px; columns 280px wide.
- Phone (under 720px): one list fills the screen, columns scroll horizontally with snap, one at a time.
  The sidebar becomes a sheet. The task panel becomes a full-screen page.
- Task panel: 560px wide on desktop, beside the board. The board stays visible behind it.

## States

Every control has: rest, hover (`--hover`), focus-visible (2px `--accent` outline, 2px offset), active,
disabled (ink-3, no hover), and, where relevant, selected (`--accent-tint` with a 2px accent edge).
Slips being dragged leave a dashed `--line-strong` outline at their origin. Saving shows a quiet
"Saving…" in ink-3; a failure shows plain text in `--danger` next to the field, not a modal.

Every screen has a skeleton (grey `--sunken` blocks, no shimmer), an empty state that names the next action,
and an error state that says what happened and what to do.

## Motion

State changes take 120ms; panels and sheets 180ms; both use `--ease`. Nothing loops. Under
`prefers-reduced-motion`, every transition is effectively instant. Drag feedback is the origin outline and the
moving slip, with no bounce.

## Accessibility

- Contrast: text 4.5:1 minimum; UI boundaries and input borders 3:1 minimum.
- Touch: targets are 44px on coarse pointers (`--target`); 32px with a mouse.
- Dialogs use the native `<dialog>`, trap focus, and return focus to the control that opened them.
- Every drag can be done with the keyboard (space to pick up, arrows to move, space to drop, escape to cancel),
  and each step is announced in a live region.
- Shortcuts: `/` search, `n` new task, `?` help. None fire while typing.
- Status text is plain: "Offline, reconnecting…", "Saved", "Couldn't move this task. It was put back."
