'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useBoard } from '@/lib/board-store';
import { firstSteps, onRemembered } from '@/lib/remember';
import { useSession } from '@/lib/session-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { Button } from '@/components/ui/Button';
import { IconCheck, IconClose } from '@/components/ui/icons';
import { InviteDialog } from '@/components/invite/InviteDialog';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './arrival.module.css';

/** The first place a new task can be typed that is on the screen. */
function quickAdd(): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>('[data-quick-add]')].find((el) => el.getClientRects().length > 0) ?? null;
}

/**
 * What the board page adds to the board: after a board was just made (?first=1) the cursor goes to its first task,
 * and a new team sees its two next steps until they are done or dismissed.
 */
export function BoardArrival({ workspaceId, boardId }: { workspaceId: string; boardId: string }) {
  const first = useSearchParams().get('first') === '1';
  const ready = useBoard((s) => s.status === 'ready' && s.board?.id === boardId);

  useEffect(() => {
    if (!first || !ready) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const done = () => {
      const url = new URL(window.location.href);
      url.searchParams.delete('first');
      window.history.replaceState(window.history.state, '', url);
    };
    const look = () => {
      const field = quickAdd();
      // The columns come a moment after the board does. A board without lists has no field, so don't wait long.
      if (!field && (tries += 1) < 20) {
        timer = setTimeout(look, 50);
        return;
      }
      field?.focus();
      done();
    };
    look();
    return () => clearTimeout(timer);
  }, [first, ready]);

  return <NextSteps workspaceId={workspaceId} boardId={boardId} ready={ready} />;
}

function NextSteps({ workspaceId, boardId, ready }: { workspaceId: string; boardId: string; ready: boolean }) {
  const { t } = useT();
  const [inviting, setInviting] = useState(false);
  const steps = useSyncExternalStore(
    onRemembered,
    () => firstSteps.get(workspaceId),
    () => null,
  );
  const role = useSession((s) => s.workspaces.find((w) => w.id === workspaceId)?.role);
  const members = useWorkspaces((s) => s.byId[workspaceId]?.data?.members.length ?? 0);
  const hasTask = useBoard((s) => Object.keys(s.tasks).length > 0);
  const canInvite = role === 'owner' || role === 'admin';
  const invited = steps === 'invited' || members > 1;
  const finished = ready && hasTask && (invited || !canInvite) && members > 0;

  useEffect(() => {
    if (steps && finished && !inviting) firstSteps.end(workspaceId);
  }, [steps, finished, inviting, workspaceId]);

  if (!steps || !ready || !members || role === 'viewer' || (finished && !inviting)) return null;

  return (
    <>
      <aside className={styles.steps} aria-label={t('steps.label')}>
        <span className={styles.lead}>{t('steps.lead')}</span>
        <ul>
          <li>
            {hasTask ? (
              <span className={styles.done}>
                <IconCheck />
                {t('steps.taskDone')}
              </span>
            ) : (
              <Button variant="ghost" size="small" onClick={() => quickAdd()?.focus()}>
                {t('steps.task')}
              </Button>
            )}
          </li>
          {canInvite ? (
            <li>
              {invited ? (
                <span className={styles.done}>
                  <IconCheck />
                  {t('steps.inviteDone')}
                </span>
              ) : (
                <Button variant="ghost" size="small" onClick={() => setInviting(true)}>
                  {t('steps.invite')}
                </Button>
              )}
            </li>
          ) : null}
        </ul>
        <Button variant="ghost" size="small" icon className={styles.close} aria-label={t('steps.dismiss')} onClick={() => firstSteps.end(workspaceId)}>
          <IconClose />
        </Button>
      </aside>
      <InviteDialog open={inviting} onClose={() => setInviting(false)} workspaceId={workspaceId} boardId={boardId} />
    </>
  );
}
