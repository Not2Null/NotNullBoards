'use client';

import { useEffect, useRef } from 'react';
import type { List } from '@/lib/types';
import { useT } from '@/components/i18n/LocaleProvider';
import { ListMenu } from './ListMenu';
import { IconFinished } from './icons';
import styles from './board.module.css';

type Props = {
  lists: List[];
  /** How many tasks each list shows. */
  counts: Record<string, number>;
  current: string | null;
  onPick: (listId: string) => void;
  canEdit: boolean;
};

/** On a phone: the lists by name, with the one in view marked. Tap, or swipe the board itself. */
export function ListNav({ lists, counts, current, onPick, canEdit }: Props) {
  const { t, number } = useT();
  const row = useRef<HTMLDivElement>(null);
  const list = lists.find((l) => l.id === current);

  useEffect(() => {
    const tab = row.current?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!tab || !row.current) return;
    // Only the row of names moves; scrollIntoView could move the page with it.
    const box = row.current.getBoundingClientRect();
    const at = tab.getBoundingClientRect();
    const by = at.left < box.left ? at.left - box.left - 8 : at.right > box.right ? at.right - box.right + 8 : 0;
    if (by) row.current.scrollBy({ left: by });
  }, [current, lists.length]);

  return (
    <>
      <nav className={styles.listNav} aria-label={t('board.lists')}>
        <div ref={row} className={styles.listTabs}>
          {lists.map((l) => (
            <button key={l.id} type="button" className={styles.listTab} aria-current={current === l.id ? 'true' : undefined} onClick={() => onPick(l.id)}>
              <bdi className="cut">{l.name}</bdi>
              {l.finished ? (
                <span className={styles.tabMark}>
                  <IconFinished size={12} />
                  <span className="visually-hidden">{t('list.finished')}</span>
                </span>
              ) : null}
              <span className={styles.tabCount} aria-hidden="true">
                {number(counts[l.id] ?? 0)}
              </span>
              <span className="visually-hidden">{t('list.taskCount', { count: counts[l.id] ?? 0 })}</span>
            </button>
          ))}
        </div>
      </nav>
      {canEdit && list ? <ListMenu key={list.id} list={list} triggerClassName={styles.tool} /> : null}
    </>
  );
}
