'use client';

import board from '@/components/board/Columns.module.css';
import { useT } from '@/components/i18n/LocaleProvider';
import { starterName, type Starter } from './StarterLists';
import styles from './starter.module.css';

/** The board that is about to be made, drawn with the board's own columns. A picture: the form beside it says the same. */
export function BoardPreview({ name, starters }: { name: string; starters: Starter[] }) {
  const { t } = useT();
  const lists = starters.filter((s) => s.on);
  return (
    <div className={styles.preview} aria-hidden="true">
      <p className={styles.previewName}>
        <bdi className="cut">{name.trim() || t('workspace.boardPlaceholder')}</bdi>
      </p>
      {lists.length ? (
        <div className={`${board.columns} ${styles.previewColumns}`}>
          {lists.map((s) => (
            <div key={s.key} className={`${board.column} ${styles.previewColumn}`}>
              <div className={board.head}>
                <p className={board.name}>
                  <bdi className="cut">{starterName(s, t)}</bdi>
                </p>
              </div>
              <div className={styles.previewBody}>
                <span className={styles.previewAdd}>{t('list.addPlaceholder')}</span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className={styles.previewNone}>{t('start.noLists')}</p>
      )}
    </div>
  );
}
