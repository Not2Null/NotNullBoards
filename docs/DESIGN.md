# Tickln design

A working paper planner: fine rules, square slips, calm surroundings, one burnt orange for what is active or
urgent. [EXPERIENCE.md](EXPERIENCE.md) says what the screens should become; this file says what to build them
from. Paths are under `frontend/`.

## Look

- Warm paper. No drop shadows, gradients, glass or blur; hairlines (`--hairline`) separate things, and popovers
  and dialogs add a scrim or a hairline border.
- Tasks are compact slips, never large cards. A task is lighter than its list, in dark mode too.
- No emoji, decorative illustration, stat tiles, greeting banners or charts without real data.

## Tokens (`app/globals.css`)

CSS modules use token names only, never raw colours. Light is the default; dark follows the system unless
Account sets `data-theme` on `<html>`.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#f4f0e6` | `#161411` | page |
| `--sunken` | `#eae4d6` | `#1e1b17` | list ground, inputs at rest |
| `--surface` | `#fbf9f3` | `#2b2620` | task, panel, dialog, menu |
| `--hover` | `#efe9dc` | `#37312a` | hover |
| `--line` | `#d8d0be` | `#484035` | hairline; never the only edge of a control |
| `--line-strong` | `#857b68` | `#918675` | control border (3:1) |
| `--ink`, `--ink-2`, `--ink-3` | `#1e1a14`, `#5a5345`, `#6a6253` | `#ede7db`, `#b5ada0`, `#aaa193` | text |
| `--accent`, `--on-accent` | `#b0401a`, `#ffffff` | `#f2895e`, `#17110c` | focus, primary button, selection, urgent |
| `--danger`, `--on-danger` | `#9a1e14`, `#ffffff` | `#ff8a80`, `#17110c` | errors, destructive actions |

Labels: eight pairs `--label-<colour>-fg` on `--label-<colour>-bg`, always shown with the name.

`tests/unit/contrast.test.ts` measures every pair (text 4.5:1, control borders and focus ring 3:1). **A new
pairing of text or border and ground goes into its `TEXT` or `CONTROLS` list.**

Dark values are written twice (system dark and chosen dark): change both.

- **Space** `--s-1…12` on a 4px grid. **Radius** `--r-1` 3px (slips, controls), `--r-2` 6px (dialogs).
- **Motion** `--dur-fast` 120ms (hover, selection), `--dur` 180ms (panels, sheets), `--dur-mark` 900ms (a change
  by somebody else), all with `--ease`. Nothing loops; reduced motion makes it instant.
- **Targets** `--target`: 32px, 44px on coarse pointers.

## Type

- `--font-ui`: Source Sans 3, then Noto Sans Arabic. `--font-display`: Source Serif 4, then Noto Naskh Arabic
  (wordmark, board names, task titles in the panel, headlines).
- Sizes are pairs: `--fs-x` with `--lh-x`. Named steps: `hero`, `title`, `slip`, `detail`, `input` (16px on
  phones, so the browser doesn't zoom). Always set the line height from the token: Arabic adds 4px to it.
- No letter spacing in Arabic (a global rule removes it). Numbers that line up use `tabular-nums`.
- Fonts are self-hosted woff2 subsets in `public/fonts/v1` with their OFL texts and `SOURCES.md`; declarations in
  `app/fonts.css`. The Source families are renamed "Tickln Sans" and "Tickln Serif" because their licence
  reserves "Source". Rebuild with `scripts/build-fonts.py`; a changed file needs a new folder number (`v2`), as
  they are cached for good. Arabic files download only when a page has Arabic.

## Words

Nothing a person reads or hears is written in a component. Each area has a file in `lib/i18n/messages/`
with `en` and `ar` side by side. To add a word:

1. Add `'area.name': '…'` to `en` and to `ar` in the same file. `{name}` marks a value.
2. A counted sentence is `{ one, other }` in English and all six forms in Arabic, with `{count}`.
3. Use it:

```tsx
const { t, rich, day, longDay, ago, number, list, locale, dir } = useT(); // components/i18n/LocaleProvider
const { t } = await getT();                                               // server: lib/i18n/server
tr('toast.key');                                                          // browser code outside React: lib/i18n/active
```

`rich` is `t` for sentences with a link or element inside. Never join sentences from pieces; dates and numbers
come from the helpers (Latin digits in Arabic). Errors: `describeError(err)` and `fieldErrors(err)` from
`lib/api` word the server's reason or code (`error.<reason>`, `error.<CODE>`, `field.<code>`); the server's
English is never shown.

Arabic: clear Modern Standard Arabic, short, not word for word, neutral about gender where possible, and the
same terms as the table in EXPERIENCE.md. The language is the `tickln-lang` cookie, else `Accept-Language`, else
English; `LanguageSwitch` and `LanguageMenu` (`components/i18n/LanguageSwitch`) change it without a reload.

Checks: a missing or extra key is a type error; `i18n.test.ts` compares placeholders; `words.test.ts` finds
words written into code.

## Right to left

- Logical properties only (`margin-inline-start`, `inset-inline-end`, `text-align: start`). Shadows and
  horizontal translations have no logical form: add a `:dir(rtl)` twin and list both in
  `tests/unit/logical.test.ts`.
- An icon that points somewhere takes `data-mirror` (see `components/ui/icons.tsx`).
- User text follows its own direction. Paragraphs and inputs (title, description, comment) take `dir="auto"`;
  `TextField` and `TextArea` do it themselves. A name in a heading, row or sentence goes in `<bdi>`, so that it
  stays aligned with the page; if it is cut to one line, `<bdi className="cut">`.
- Emails, links and task numbers: `<bdi dir="ltr">`.
- The next list is to the left. `components/board/sideways.ts` moves tasks and lists by keyboard and scrolls
  the row while dragging; use it with any new board. Don't give the drag overlay a fixed width: it is measured
  from the slip.

## Shared pieces (`components/ui`)

| Need | Use |
|---|---|
| Actions | `Button` (`variant`, `size`, `busy`), `IconButton` (`label` required) |
| Forms | `TextField`, `TextArea`, `SelectField` from `Field` |
| One of a few | `Switch` (native radios) |
| List of actions | `Menu`, `MenuItem` (`checked` for a choice), `MenuSeparator` |
| Panel by a button | `Popover` |
| Modal | `Dialog`; `Sheet` on phones |
| Labels, filters | `Chip` (`pressed`, `onRemove`), `LabelChip` |
| People | `Avatar`, `AvatarStack` |
| Feedback | `toast()` from `lib/toast-store` with `action: { label, run }` for Undo, shown by `Toaster`; `SaveState` |
| Nothing to show | `Skeleton`, `SlipSkeleton`, `EmptyState`, `ErrorState` from `States` |
| Icons | `icons.tsx`: line, 16px (20px on touch), stroke 1.75 |

All of them, in their states, are on `/dev/ui` under `npm run dev` (404 in production).

## Rules for every screen

- Each control has rest, hover, focus-visible (2px `--accent` outline), active, disabled and, where it applies,
  selected. In forced colours, what is chosen needs `aria-current` or `aria-pressed` to get its outline.
- Skeletons have the final geometry; content stays during a refresh; an error never empties a field.
- An empty state names the next action. Saved, saving and failed sit next to the field, not in a modal.
- Native `<dialog>` and popover. Escape closes; focus returns to what opened it.
- Every drag works from the keyboard and is announced. Shortcuts `/`, `n`, `?` never fire while typing.
