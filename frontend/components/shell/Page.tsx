'use client';

import type { ReactNode } from 'react';
import { MenuButton } from './MenuButton';
import styles from './Page.module.css';

/**
 * A screen of the app outside the board: a title line that stays, with the way to the sidebar on a phone, and the
 * content under it. `size` is how wide the content may grow.
 */
export function Page({ title, sub, actions, size = 'text', children }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; size?: 'text' | 'form' | 'full'; children: ReactNode }) {
  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <MenuButton />
        <h1 className={styles.title}>{title}</h1>
        {actions ? <div className={styles.actions}>{actions}</div> : null}
      </header>
      <div className={`${styles.body} ${styles[size]}`}>
        {sub ? <p className={styles.sub}>{sub}</p> : null}
        {children}
      </div>
    </div>
  );
}

/** A ruled part of a page: what it is about beside it on a wide screen, above it on a narrow one. */
export function Section({ id, title, hint, children }: { id: string; title: ReactNode; hint?: ReactNode; children?: ReactNode }) {
  return (
    <section className={styles.section} aria-labelledby={id}>
      <div className={styles.about}>
        <h2 id={id} className={styles.sectionTitle}>
          {title}
        </h2>
        {hint ? <p className={styles.hint}>{hint}</p> : null}
      </div>
      <div className={styles.content}>{children}</div>
    </section>
  );
}
