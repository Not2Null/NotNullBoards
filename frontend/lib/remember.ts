// What this browser keeps to make coming back easier: ids, times and dismissals only, never anything a person wrote
// and nothing that signs anybody in. Private mode just forgets.

const listeners = new Set<() => void>();
let version = 0;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Private mode: the choice is not kept.
  }
  version += 1;
  listeners.forEach((fn) => fn());
}

/** For useSyncExternalStore: `changes` grows with every write, so that a reader knows to look again. */
export function onRemembered(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export const rememberedVersion = () => version;

export type BoardPlace = { ws: string; board: string };

/** The board each person looked at last. */
export const lastBoard = {
  get(userId: string): BoardPlace | null {
    const [ws, board] = (read(`tickln-last:${userId}`) ?? '').split('/');
    return ws && board ? { ws, board } : null;
  },
  set(userId: string, ws: string, board: string) {
    if (read(`tickln-last:${userId}`) !== `${ws}/${board}`) write(`tickln-last:${userId}`, `${ws}/${board}`);
  },
};

/** When the sample workspace of this person ends. The API doesn't say, so it is noted when the demo is opened. */
export const demoEnds = {
  get(userId: string): number | null {
    const at = Number(read(`tickln-demo-ends:${userId}`));
    return Number.isFinite(at) && at > 0 ? at : null;
  },
  set(userId: string, at: number) {
    write(`tickln-demo-ends:${userId}`, String(at));
  },
};

export type Steps = 'open' | 'invited';

/** The quiet next steps of a team that was just made. Null when there are none, or they were dismissed. */
export const firstSteps = {
  get(workspaceId: string): Steps | null {
    const value = read(`tickln-steps:${workspaceId}`);
    return value === 'open' || value === 'invited' ? value : null;
  },
  begin(workspaceId: string) {
    write(`tickln-steps:${workspaceId}`, 'open');
  },
  invited(workspaceId: string) {
    if (read(`tickln-steps:${workspaceId}`) === 'open') write(`tickln-steps:${workspaceId}`, 'invited');
  },
  end(workspaceId: string) {
    write(`tickln-steps:${workspaceId}`, null);
  },
};
