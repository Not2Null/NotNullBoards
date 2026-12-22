import { initials } from '@/lib/format';
import styles from './Avatar.module.css';

/** Initials on the person's own colour. The name is always available to screen readers. */
export function Avatar({ name, color, size = 'sm' }: { name: string; color: string; size?: 'sm' | 'lg' }) {
  return (
    <span className={`${styles.avatar} ${size === 'lg' ? styles.lg : ''}`} style={{ background: color }} title={name} aria-label={name} role="img">
      {initials(name)}
    </span>
  );
}

export function AvatarStack({ people, max = 4 }: { people: { name: string; color: string }[]; max?: number }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className={styles.stack}>
      {shown.map((p, i) => (
        <Avatar key={`${p.name}-${i}`} name={p.name} color={p.color} />
      ))}
      {extra > 0 ? <span className={styles.more}>+{extra}</span> : null}
    </span>
  );
}
