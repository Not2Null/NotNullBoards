'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { create, describeError, fieldErrors } from '@/lib/api';
import { firstSteps, lastBoard } from '@/lib/remember';
import { useSession } from '@/lib/session-store';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { Skeleton } from '@/components/ui/States';
import { useT } from '@/components/i18n/LocaleProvider';
import { Page } from '@/components/shell/Page';
import { BoardPreview } from './BoardPreview';
import { freshStarters, StarterLists, starterName, startersToSend } from './StarterLists';
import styles from './starter.module.css';

type Errors = { name?: string; boardName?: string; lists?: string; form?: string };

/**
 * After signing in: go back to the board looked at last. Somebody without a team (or who asks for another one, with
 * ?new=1) fills in one form: the team, its first board and the lists to start with.
 */
export function Start() {
  const router = useRouter();
  const { t } = useT();
  const another = useSearchParams().get('new') === '1';
  const status = useSession((s) => s.status);
  const userId = useSession((s) => s.user?.id ?? null);
  const workspaces = useSession((s) => s.workspaces);
  const [name, setName] = useState('');
  const [boardName, setBoardName] = useState('');
  const [starters, setStarters] = useState(freshStarters);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  // Once the team exists the list of workspaces fills, and that must not send the reader somewhere else.
  const creating = useRef(false);
  const leave = !another && workspaces.length > 0;

  useEffect(() => {
    if (status !== 'authed' || !userId || !leave || creating.current) return;
    const last = lastBoard.get(userId);
    const ws = workspaces.find((w) => w.id === last?.ws) ?? workspaces[0]!;
    router.replace(`/w/${ws.id}`);
  }, [status, userId, leave, workspaces, router]);

  if (status !== 'authed' || (leave && !busy)) {
    return (
      <Page title={t('start.opening')}>
        <Skeleton rows={2} label={t('start.opening')} />
      </Page>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found: Errors = {};
    if (!name.trim()) found.name = t('start.nameMissing');
    if (!boardName.trim()) found.boardName = t('workspace.boardNameMissing');
    if (starters.some((s) => s.on && !starterName(s, t).trim())) found.lists = t('starter.nameMissing');
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    creating.current = true;
    try {
      const lists = startersToSend(starters, t);
      const made = await create<{ workspace: { id: string }; board: { id: string } }>('/workspaces', { name: name.trim(), boardName: boardName.trim(), ...(lists.length ? { lists } : {}) });
      firstSteps.begin(made.workspace.id);
      await useSession.getState().refreshWorkspaces();
      router.replace(`/w/${made.workspace.id}/b/${made.board.id}?first=1`);
    } catch (err) {
      creating.current = false;
      const fields = fieldErrors(err);
      setErrors(fields?.name || fields?.boardName || fields?.lists ? fields : { form: describeError(err) });
      setBusy(false);
    }
  }

  return (
    <Page title={another ? t('start.newTitle') : t('start.title')} sub={t('start.lede')} size="form">
      <div className={styles.layout}>
        <form className={styles.form} onSubmit={submit} noValidate>
          <TextField label={t('workspace.teamName')} value={name} onChange={(e) => setName(e.target.value)} error={errors.name} hint={t('workspace.teamHint')} placeholder={t('start.placeholder')} maxLength={80} autoComplete="organization" autoFocus />
          <TextField label={t('workspace.boardName')} value={boardName} onChange={(e) => setBoardName(e.target.value)} error={errors.boardName} placeholder={t('workspace.boardPlaceholder')} maxLength={80} autoComplete="off" />
          <StarterLists value={starters} onChange={setStarters} error={errors.lists} />
          {errors.form ? (
            <p className={styles.error} role="alert">
              {errors.form}
            </p>
          ) : null}
          <div>
            <Button type="submit" variant="primary" busy={busy}>
              {t('workspace.createBoard')}
            </Button>
          </div>
          <p className={styles.hint}>{t('start.inviteHint')}</p>
        </form>
        <BoardPreview name={boardName} starters={starters} />
      </div>
    </Page>
  );
}
