'use client';

import { useMemo } from 'react';
import { useT } from '@/components/i18n/LocaleProvider';
import { segments } from '@/lib/mentions';
import styles from './MentionText.module.css';

type Person = { userId: string; name: string };

type Props = {
  /** Text as it is stored, with `@[user id]` for mentions. */
  text: string;
  /** Everybody who can be named: the members and former members of the workspace, or the `people` of an updates answer. */
  people: readonly Person[];
  /** Off where the text stands inside a link or a button, which can't hold another link. */
  links?: boolean;
};

/**
 * A comment or description as people read it: names for mentions, web addresses as links, everything else as plain text.
 * Put it in an element with `dir="auto"` and `white-space: pre-wrap`: names are isolated and don't decide its direction.
 */
export function MentionText({ text, people, links = true }: Props) {
  const { t } = useT();
  const parts = useMemo(() => segments(text), [text]);
  const nameOf = (id: string) => people.find((p) => p.userId === id)?.name ?? t('task.someone');
  return (
    <>
      {parts.map((part, i) =>
        part.type === 'mention' ? (
          <bdi key={i} className={styles.mention}>
            @{nameOf(part.id)}
          </bdi>
        ) : part.type === 'link' && links ? (
          <a key={i} className={styles.link} href={part.href} target="_blank" rel="noopener noreferrer nofollow" dir="ltr">
            {part.text}
          </a>
        ) : (
          part.text
        ),
      )}
    </>
  );
}
