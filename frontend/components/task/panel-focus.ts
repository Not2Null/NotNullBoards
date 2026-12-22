// Where focus goes when the panel opens, moves to another task and closes. Each task has its own address, so the
// panel is built anew for each one; what has to survive that lives here.

let opener: HTMLElement | null = null;
/** The task the panel was opened on. */
let openedOn = '';
let keep: 'previous' | 'next' | null = null;
let showing = false;

/** Whether a panel is already on screen, so that going to the next task doesn't bring it in again. */
export const panelShowing = () => showing;

/** Call just before going to the neighbouring task, so that the same button has the focus there. */
export function keepFocusOn(which: 'previous' | 'next') {
  keep = which;
}

export function takeKeptFocus() {
  const kept = keep;
  keep = null;
  return kept;
}

export function panelOpened(taskId: string) {
  showing = true;
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body && !active.closest('[data-testid="task-panel"]')) {
    opener = active;
    openedOn = taskId;
  } else if (!opener) openedOn = taskId;
}

/** The task on the board or in the list: a slip, a row or a link, whichever the view has. */
function onScreen(taskId: string, label: string): HTMLElement | null {
  const slip = document.getElementById(`pos-${taskId}`)?.closest<HTMLElement>('article');
  return (
    slip ??
    document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(taskId)}"]`) ??
    document.querySelector<HTMLElement>(`a[href*="/t/${CSS.escape(taskId)}"]`) ??
    (label ? document.querySelector<HTMLElement>(`[aria-label="${CSS.escape(label)}"]`) : null)
  );
}

/** After the panel of `taskId` is gone. Does nothing when another task's panel took its place. */
export function panelClosed(taskId: string, label: string) {
  setTimeout(() => {
    if (document.querySelector('[data-testid="task-panel"]')) return;
    showing = false;
    const back = opener && document.contains(opener) ? opener : null;
    const target = (openedOn === taskId ? back : null) ?? onScreen(taskId, label) ?? back ?? document.getElementById('main');
    opener = null;
    keep = null;
    // The person may already be somewhere else, for example after clicking a field outside the panel.
    const active = document.activeElement;
    if (active && active !== document.body && document.contains(active)) return;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, 0);
}
