'use client';

import type { Member } from '@/lib/types';
import { Avatar } from '@/components/ui/Avatar';
import { Popover } from '@/components/ui/Popover';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './board.module.css';

/** How many faces show before the rest become a number. */
const SHOWN = 3;

/** The people of the workspace, those on the board first. Press for everybody by name. */
export function Faces({ members, here, me }: { members: Member[]; here: string[]; me: string | null }) {
  const { t, number } = useT();
  if (!members.length) return null;
  const rank = (m: Member) => (m.userId === me ? 1 : here.includes(m.userId) ? 0 : 2);
  const people = [...members].sort((a, b) => rank(a) - rank(b));
  const present = (m: Member) => m.userId !== me && here.includes(m.userId);
  const rest = people.length - SHOWN;

  return (
    <Popover
      label={t('board.peopleCount', { count: members.length })}
      align="end"
      triggerClassName={styles.faces}
      trigger={
        <>
          {people.slice(0, SHOWN).map((m) => (
            <span key={m.userId} className={styles.face} data-here={present(m) ? 'true' : undefined} aria-hidden="true">
              <Avatar name={m.name} color={m.color} />
            </span>
          ))}
          {rest > 0 ? (
            <span className={styles.faceMore} aria-hidden="true">
              <bdi dir="ltr">+{number(rest)}</bdi>
            </span>
          ) : null}
        </>
      }
    >
      <ul className={styles.people}>
        {people.map((m) => (
          <li key={m.userId}>
            <Avatar name={m.name} color={m.color} />
            <span className={styles.person}>
              <bdi className="cut">{m.userId === me ? t('board.you', { name: m.name }) : m.name}</bdi>
            </span>
            {present(m) ? <span className={styles.hereNow}>{t('board.hereNow')}</span> : null}
          </li>
        ))}
      </ul>
    </Popover>
  );
}
