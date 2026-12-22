import type { LabelColour } from '@/lib/types';
import styles from './LabelChip.module.css';

/** A label is its name, always. The colour is a second cue, never the only one. */
export function LabelChip({ name, colour }: { name: string; colour: LabelColour }) {
  return (
    <span
      className={styles.chip}
      style={{ background: `var(--label-${colour}-bg)`, color: `var(--label-${colour}-fg)` }}
    >
      <bdi className="cut">{name}</bdi>
    </span>
  );
}
