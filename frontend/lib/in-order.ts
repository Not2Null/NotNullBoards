/**
 * Sends one person's changes to the same task one after the other, in the order they were made.
 * Without this, two quick edits would both name the version seen before the first one, and the server
 * would report the second as a conflict with the person's own change.
 */
export function createInOrder() {
  const last = new Map<string, Promise<unknown>>();
  // taskId -> how far this tab's own saves moved a version: seen version -> version after our save.
  // Kept after the last save, because an edit begun while it ran still names the version from before it.
  const own = new Map<string, Map<number, number>>();

  return {
    run<T>(key: string, send: () => Promise<T>): Promise<T> {
      const result = (last.get(key) ?? Promise.resolve()).then(send, send);
      last.set(key, result);
      const done = () => {
        if (last.get(key) === result) last.delete(key);
      };
      result.then(done, done);
      return result;
    },

    /** The version to send for an edit made while `seen` was on the screen: later only by our own saves. */
    versionFor(key: string, seen: number): number {
      const steps = own.get(key);
      let version = seen;
      while (steps?.has(version)) version = steps.get(version)!;
      return version;
    },

    /** Our save went from `sent` to `now`. If somebody else's change came in between, their edit stays unseen. */
    saved(key: string, sent: number, now: number) {
      if (now !== sent + 1) return;
      const steps = own.get(key) ?? new Map<number, number>();
      steps.set(sent, now);
      own.set(key, steps);
    },
  };
}
