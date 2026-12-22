// Which words differ between two versions of a text, so that a conflict can mark them.

export type Piece = { text: string; changed: boolean };

// Words, runs of space, and single marks.
const tokens = (text: string) => text.match(/\s+|[\p{L}\p{M}\p{N}_]+|./gu) ?? [];
const LIMIT = 1_500_000;

function join(parts: string[], kept: boolean[]): Piece[] {
  const out: Piece[] = [];
  parts.forEach((text, i) => {
    let changed = !kept[i];
    // A space between two changed words belongs to the change, so that it is marked in one stroke.
    if (!changed && /^\s+$/.test(text) && i > 0 && i < parts.length - 1 && !kept[i - 1] && !kept[i + 1]) changed = true;
    const last = out[out.length - 1];
    if (last && last.changed === changed) last.text += text;
    else out.push({ text, changed });
  });
  return out;
}

export function diffWords(a: string, b: string): [Piece[], Piece[]] {
  const x = tokens(a);
  const y = tokens(b);
  const keptX = x.map(() => false);
  const keptY = y.map(() => false);
  let head = 0;
  while (head < x.length && head < y.length && x[head] === y[head]) {
    keptX[head] = keptY[head] = true;
    head += 1;
  }
  let tail = 0;
  while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) {
    keptX[x.length - 1 - tail] = keptY[y.length - 1 - tail] = true;
    tail += 1;
  }
  const n = x.length - head - tail;
  const m = y.length - head - tail;
  // Longest common subsequence of the middle. Beyond the limit the whole middle counts as changed.
  if (n > 0 && m > 0 && n * m <= LIMIT) {
    const width = m + 1;
    const table = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        table[i * width + j] = x[head + i] === y[head + j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
      }
    }
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (x[head + i] === y[head + j]) {
        keptX[head + i] = keptY[head + j] = true;
        i += 1;
        j += 1;
      } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) i += 1;
      else j += 1;
    }
  }
  return [join(x, keptX), join(y, keptY)];
}
