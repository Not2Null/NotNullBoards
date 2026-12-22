# Tickln: the experience

Release test: a new team creates a board, adds a real task, invites a colleague and sees that colleague move it, without instructions. The same in Arabic, in dark mode, at phone size and with the keyboard alone.

Direction: **a working paper planner.** Fine rules, square slips, calm surroundings, burnt orange only for what is active or urgent. Structure is felt, not seen. No dashboards, decorative numbers, cover images, gradients or extra navigation layers.

## Visual system

| Token | Light | Dark |
|---|---|---|
| paper | `#F4F0E6` | `#161411` |
| list ground | `#EAE4D6` | `#1E1B17` |
| task and panel | `#FBF9F3` | `#2B2620` |
| ink | `#1E1A14` | `#EDE7DB` |
| ink, secondary | `#5A5345` | `#B5ADA0` |
| ink, quiet | `#6A6253` | `#AAA193` |
| hairline | `#D8D0BE` | `#484035` |
| control border | `#857B68` | `#918675` |
| accent / on accent | `#B0401A` / `#FFFFFF` | `#F2895E` / `#17110C` |
| error | `#9A1E14` | `#FF8A80` |

In dark mode a task is lighter than its list, never darker. Text reaches 4.5:1 and control borders 3:1; measure it, adjust the value if it fails.

- **Type:** Source Serif 4 for the wordmark, board names, task titles in the panel. Source Sans 3 for everything else. Arabic: Noto Naskh Arabic and Noto Sans Arabic. All SIL OFL 1.1, self-hosted, only the needed subsets, no layout jump.
- **Sizes:** landing 56/60 (phone 36/42), board and task titles 22/28, slips 14/20 weight 500, details 12/16, phone inputs 16/24. Arabic gets 4 px more line height and no letter spacing.
- **Space:** 4, 8, 12, 16, 24, 32. Slips 10 × 12 padding, 8 apart, corners 3; panels 6.
- **Icons:** line, 16 px, stroke 1.75, 20 px on touch. Urgent has an exclamation mark as well as colour.
- **Motion:** 120 ms for hover and selection, 180 ms for panels, `cubic-bezier(.2,.7,.2,1)`. A change by somebody else is marked for 900 ms and never moves focus. Nothing moves under reduced motion.

## Rules for the code

- Every visible word comes from one catalogue with English and Arabic, checked by types so none can be missing. Plurals through `Intl.PluralRules`, dates and numbers through `Intl`. Language is chosen from the browser, changed in the account menu and on public pages, and remembered.
- Only logical CSS properties. Direction of names, titles, descriptions and comments follows their own text (`dir="auto"`); emails, links and task numbers are isolated.
- Touch targets 44 px, visible 2 px focus ring, focus goes back to where it was after a dialog.
- Skeletons have the final geometry. What is on screen stays during a refresh. An error never empties a field.
- Viewers see "Read only" and no editing controls; search and filters stay.

## What changes

1. **Board header.** Wide: 52 px title row with the real workspace name, 44 px tools row; Board and List as one switch, Archive in the board menu, three faces and a count. Phone: 52 px row (menu, shortened name, search, more), under it a 44 px navigator of the lists with counts, and Filter. Add task sits in a bottom bar. First task within 160 px from the top. Swipe or tap changes the list; the list is remembered.
2. **First minutes.** One form asks for team and board name and shows three starter lists (To do, In progress, Done) that can be changed or left out. Then the cursor is in the first task. The demo has a small steady line: when it ends, and a way to a real account.
3. **Task panel.** Wide 560 px, phone full screen with one Back. Order: title, people and due date, list/priority/labels in compact rows, description, checklist, comments, history folded. Only chosen values are shown. The comment field stays above the keyboard.
4. **Filters.** Search, Mine, Filter and removable chips. Wide: 320 px popover. Phone: sheet with the number of results. A list emptied by a filter says so and offers to clear it.
5. **Invite** beside the faces. Role (Member first), what the link gives access to, when it ends, copy, withdraw. The invited person sees who invited them to which team and board and with which account, and lands on that board.
6. **Trust.** Saved, saving and failed next to the field. A conflict shows both versions, side by side or one above the other. Offline: "You can read this board, but changes need a connection."
7. **Moving.** 280 px columns, 12 px gaps, quick entry right after the last slip, the rest of the column takes drops. "Move to…" on every slip: list and position, by tap or keyboard. Undo. The list view becomes stacked rows on a phone.
8. **Coming back.** Last board is restored. "My tasks" (overdue, today, upcoming, no date) and "Updates" (assigned to you, mentioned, commented on your task), grouped by task, live, with a clear read action.

A list can be marked as the one for finished work, whatever its name; tasks there are never overdue.

## Later, on purpose

Bulk editing, global search, import from Trello, email digests.

## Words

| English | Arabic |
|---|---|
| Board / List / Archive | اللوحة / القائمة / الأرشيف |
| Add task | إضافة مهمة |
| Create your first board | أنشئ لوحتك الأولى |
| To do / In progress / Done | للتنفيذ / قيد التنفيذ / مكتملة |
| Assigned to me | المسندة إليّ |
| No matching tasks | لا توجد مهام مطابقة |
| Clear filters | مسح عوامل التصفية |
| Invite people | دعوة أشخاص |
| Anyone with this link can join the workspace for seven days. | يمكن لأي شخص لديه هذا الرابط الانضمام إلى مساحة العمل خلال سبعة أيام. |
| Your version / Current version | نسختك / النسخة الحالية |
| Keep my changes | احتفظ بتعديلاتي |
| Offline. You can read this board, but changes need a connection. | أنت غير متصل. يمكنك قراءة اللوحة، لكن التعديل يحتاج إلى اتصال. |
| Move to… | نقل إلى… |
| Task moved. Undo | نُقلت المهمة. تراجع |
| My tasks / Updates | مهامي / المستجدات |
| You're all caught up | لا جديد لديك |
| Try again | أعد المحاولة |
| Read only | للقراءة فقط |
