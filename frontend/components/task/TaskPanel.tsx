'use client';

// The panel of one task: beside the board on a wide screen, the whole screen on a phone. Each task has its own
// address, under the view it was opened from, so that closing and moving on keep that view.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { boardStore, useBoard } from '@/lib/board-store';
import { useSession } from '@/lib/session-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { useLiveSearchParams } from '@/lib/url-filters';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { useT } from '@/components/i18n/LocaleProvider';
import type { NameOf } from '@/lib/mentions';
import { Composer } from './Composer';
import type { Mentionable } from './MentionField';
import { keepFocusOn, panelClosed, panelOpened, panelShowing, takeKeptFocus } from './panel-focus';
import { TaskBar } from './TaskBar';
import { TaskBody } from './TaskBody';
import { useNeighbours, type View } from './useNeighbours';
import { usePhonePanel } from './usePhonePanel';
import styles from './TaskPanel.module.css';

type Props = { taskId: string; workspaceId: string; boardId: string };

export function TaskPanel({ taskId, workspaceId, boardId }: Props) {
  const { t } = useT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useLiveSearchParams();
  const query = params.toString();
  const view: View = /\/b\/[^/]+\/list(\/|$)/.test(pathname) ? 'list' : /\/b\/[^/]+\/archive(\/|$)/.test(pathname) ? 'archive' : 'board';
  const base = `/w/${workspaceId}/b/${boardId}${view === 'board' ? '' : `/${view}`}`;
  const suffix = query ? `?${query}` : '';
  const boardUrl = `${base}${suffix}`;

  const userId = useSession((s) => s.user?.id ?? null);
  const role = useSession((s) => s.workspaces.find((w) => w.id === workspaceId)?.role);
  const canEdit = role === 'owner' || role === 'admin' || role === 'member';
  const isAdmin = role === 'owner' || role === 'admin';
  const workspace = useWorkspaces((s) => s.byId[workspaceId]?.data ?? null);
  const members: Mentionable[] = useMemo(() => workspace?.members ?? [], [workspace]);
  // Whoever deleted their account has no name left.
  const everyone: Mentionable[] = useMemo(
    () => [...(workspace?.members ?? []), ...(workspace?.formerMembers ?? []).map((m) => ({ ...m, name: m.name || t('common.deletedAccount') }))],
    [workspace, t],
  );
  const nameOf: NameOf = useCallback((id) => everyone.find((m) => m.userId === id)?.name ?? t('task.someone'), [everyone, t]);

  const storeTask = useBoard((s) => s.tasks[taskId]);
  const detail = useBoard((s) => s.detail[taskId]);
  const lists = useBoard((s) => s.lists);
  const task = storeTask ?? detail?.task ?? null;
  const { previous, next } = useNeighbours(taskId, view, params);

  const panel = useRef<HTMLElement>(null);
  const [arriving] = useState(() => !panelShowing());
  const phone = usePhonePanel(panel, t('common.notifications'));

  const close = useCallback(() => router.push(boardUrl, { scroll: false }), [router, boardUrl]);
  const go = useCallback(
    (which: 'previous' | 'next') => {
      const to = which === 'previous' ? previous : next;
      if (!to) return;
      keepFocusOn(which);
      router.replace(`${base}/t/${to}${suffix}`, { scroll: false });
    },
    [previous, next, router, base, suffix],
  );

  // Focus moves into the panel when it opens, and back to the task on the board when it closes.
  const slipName = useRef('');
  useEffect(() => {
    slipName.current = task ? t('slip.label', { number: task.number, title: task.title }) : '';
  });
  useEffect(() => {
    panelOpened(taskId);
    return () => panelClosed(taskId, slipName.current);
  }, [taskId]);

  const focused = useRef(false);
  useEffect(() => {
    if (!task || focused.current) return;
    focused.current = true;
    const kept = takeKeptFocus();
    const button = kept ? (document.getElementById(`task-${kept}`) as HTMLButtonElement | null) : null;
    const title = document.getElementById('task-title');
    // A title with text that isn't saved yet is a field; landing in it would save it on the way out.
    const target = button && !button.disabled ? button : title?.tagName === 'H2' ? title : panel.current;
    target?.focus({ preventScroll: true });
  }, [task]);

  useEffect(() => {
    void boardStore.getState().loadDetail(taskId);
    if (!useWorkspaces.getState().byId[workspaceId]) void useWorkspaces.getState().load(workspaceId);
  }, [taskId, workspaceId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('dialog[open], :popover-open, [data-reordering]')) return;
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && el.matches('input:not([type="checkbox"]), textarea, select, [contenteditable="true"]');
      if (e.key === 'Escape') {
        // A field has its own use for Escape.
        if (!typing) close();
      } else if (!typing && !e.metaKey && !e.ctrlKey) {
        if ((e.key === 'j' && !e.altKey) || (e.key === 'ArrowDown' && e.altKey)) {
          e.preventDefault();
          go('next');
        } else if ((e.key === 'k' && !e.altKey) || (e.key === 'ArrowUp' && e.altKey)) {
          e.preventDefault();
          go('previous');
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close, go]);

  const gone = !task && detail?.errorStatus === 404;

  return (
    <section ref={panel} className={styles.panel} aria-labelledby={task ? 'task-title' : undefined} aria-label={task ? undefined : t('task.untitled')} data-testid="task-panel" data-phone={phone || undefined} data-arrive={arriving || undefined} tabIndex={-1}>
      <TaskBar
        task={task}
        listName={task ? lists[task.listId]?.name ?? '' : ''}
        canEdit={canEdit}
        boardUrl={boardUrl}
        href={task ? `/w/${workspaceId}/b/${boardId}/t/${task.id}` : null}
        previous={previous}
        next={next}
        onGo={go}
        onClose={close}
      />
      <div className={styles.body}>
        {gone ? (
          <EmptyState title={t('task.goneTitle')} action={<Button onClick={close}>{t('task.back')}</Button>}>
            {t('task.goneBody')}
          </EmptyState>
        ) : !task && detail?.error ? (
          <ErrorState title={t('task.cantOpenTitle')} message={detail.error} onRetry={() => void boardStore.getState().loadDetail(taskId)} />
        ) : !task ? (
          <Skeleton rows={4} label={t('task.loading')} />
        ) : (
          <TaskBody
            key={task.id}
            task={task}
            canEdit={canEdit}
            isAdmin={isAdmin}
            members={members}
            everyone={everyone}
            nameOf={nameOf}
            labels={workspace?.labels ?? []}
            lists={lists}
            comments={detail?.comments ?? []}
            activity={detail?.activity ?? []}
            loaded={!!detail?.loaded}
            currentUserId={userId}
          />
        )}
      </div>
      {task && canEdit && !task.archived ? <Composer taskId={task.id} members={members} nameOf={nameOf} ready={!!detail?.loaded} /> : null}
    </section>
  );
}
