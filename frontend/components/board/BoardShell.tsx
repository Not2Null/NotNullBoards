'use client';

import { useCallback, useEffect, useMemo, useRef, useState, Suspense, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useLiveSearchParams } from '@/lib/url-filters';
import { boardStore, useBoard } from '@/lib/board-store';
import { listsInOrder } from '@/lib/board-core';
import { isFiltering, matches, readFilters, todayKey } from '@/lib/filters';
import { useConnection } from '@/lib/connection-store';
import { useSession } from '@/lib/session-store';
import { useUi } from '@/lib/ui-store';
import { useWorkspaces } from '@/lib/workspace-store';
import type { Label, Member } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, SlipSkeleton } from '@/components/ui/States';
import { IconPlus } from '@/components/ui/icons';
import { InviteDialog } from '@/components/invite/InviteDialog';
import { BoardHeader, type BoardView } from './BoardHeader';
import { Columns } from './Columns';
import { ListView } from './ListView';
import { ArchiveView } from './ArchiveView';
import { MoveDialog } from './MoveDialog';
import { ArchiveBoardDialog, HelpDialog, NewTaskDialog, RenameBoardDialog } from './BoardDialogs';
import { useIsPhone } from './use-phone';
import styles from './board.module.css';
import columns from './Columns.module.css';
import { useT } from '@/components/i18n/LocaleProvider';

type Props = { workspaceId: string; boardId: string; children: ReactNode };

const NO_LABELS: Label[] = [];
const NO_MEMBERS: Member[] = [];

/** The list each board showed last on this phone. Only ids are kept; a private window just forgets. */
const listKey = (boardId: string) => `tickln-list:${boardId}`;
function rememberedList(boardId: string): string | null {
  try {
    return localStorage.getItem(listKey(boardId));
  } catch {
    return null;
  }
}
function rememberList(boardId: string, listId: string) {
  try {
    localStorage.setItem(listKey(boardId), listId);
  } catch {
    // Private mode: the choice is not kept.
  }
}

/** Board frame: header, the current view, the task panel (as children), and board-level shortcuts. */
export function BoardShell(props: Props) {
  return (
    <Suspense fallback={null}>
      <BoardShellInner {...props} />
    </Suspense>
  );
}

function BoardShellInner({ workspaceId, boardId, children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const sp = useLiveSearchParams();
  const qs = sp.toString();
  const filters = useMemo(() => readFilters(sp), [sp]);
  const filtering = isFiltering(filters);
  const phone = useIsPhone();

  const { t, rich } = useT();
  const userId = useSession((s) => s.user?.id ?? null);
  const role = useSession((s) => s.workspaces.find((w) => w.id === workspaceId)?.role);
  const canEdit = role === 'owner' || role === 'admin' || role === 'member';
  const isAdmin = role === 'owner' || role === 'admin';
  const offline = useConnection((s) => s.state === 'reconnecting');

  const status = useBoard((s) => s.status);
  const loadError = useBoard((s) => s.loadError);
  const board = useBoard((s) => s.board);
  const lists = useBoard((s) => s.lists);
  const tasks = useBoard((s) => s.tasks);
  const labels = useWorkspaces((s) => s.byId[workspaceId]?.data?.labels) ?? NO_LABELS;
  const members = useWorkspaces((s) => s.byId[workspaceId]?.data?.members) ?? NO_MEMBERS;
  const wsLoaded = useWorkspaces((s) => !!s.byId[workspaceId]?.data);

  const view: BoardView = /\/b\/[^/]+\/list(\/|$)/.test(pathname) ? 'list' : /\/b\/[^/]+\/archive(\/|$)/.test(pathname) ? 'archive' : 'board';
  const selectedId = pathname.match(/\/t\/([^/?]+)$/)?.[1] ?? null;

  const ordered = useMemo(() => listsInOrder({ ...boardStore.getState(), lists }), [lists]);
  // How many tasks each list shows, and how many pass the filters altogether.
  const { counts, matching } = useMemo(() => {
    const finished = new Set(Object.values(lists).filter((l) => l.finished).map((l) => l.id));
    const today = todayKey();
    const counts: Record<string, number> = {};
    let matching = 0;
    for (const task of Object.values(tasks)) {
      if (!lists[task.listId] || (filtering && !matches(task, filters, today, finished))) continue;
      counts[task.listId] = (counts[task.listId] ?? 0) + 1;
      matching += 1;
    }
    return { counts, matching };
  }, [tasks, lists, filters, filtering]);

  // On a phone one list is in view. It starts where the reader left it.
  const [startList] = useState(() => (typeof window === 'undefined' ? null : rememberedList(boardId)));
  const [picked, setPicked] = useState(startList);
  const currentList = picked && lists[picked] ? picked : (ordered[0]?.id ?? null);
  const listInView = useCallback(
    (listId: string) => {
      setPicked(listId);
      rememberList(boardId, listId);
    },
    [boardId],
  );
  const pickList = useCallback(
    (listId: string) => {
      listInView(listId);
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      document.getElementById(`column-${listId}`)?.scrollIntoView({ block: 'nearest', inline: 'start', behavior: calm ? 'instant' : 'smooth' });
    },
    [listInView],
  );

  const searchRef = useRef<HTMLInputElement>(null);
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [moveId, setMoveId] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const announce = useCallback((msg: string) => {
    setNote('');
    setTimeout(() => setNote(msg), 30);
  }, []);

  useEffect(() => {
    if (userId) void boardStore.getState().open(boardId, userId);
    return () => boardStore.getState().close();
  }, [boardId, userId]);

  useEffect(() => {
    if (!wsLoaded) void useWorkspaces.getState().load(workspaceId);
  }, [workspaceId, wsLoaded]);

  // Shortcuts never fire while typing or while a dialog is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      const el = e.target as HTMLElement | null;
      if (el && el.matches('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'n' && canEdit) {
        e.preventDefault();
        setNewTaskOpen(true);
      } else if (e.key === '?') {
        e.preventDefault();
        setHelpOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [canEdit]);

  // Board views keep the search and filters from the URL when you move between them.
  const openPanel = useCallback(
    (taskId: string) => {
      const base = view === 'list' ? 'list' : view === 'archive' ? 'archive' : '';
      router.push(`/w/${workspaceId}/b/${boardId}${base ? `/${base}` : ''}/t/${taskId}${qs ? `?${qs}` : ''}`, { scroll: false });
    },
    [router, workspaceId, boardId, view, qs],
  );

  // Focus follows a task that “Move to…” sent elsewhere. A phone stays on its list, so there it goes to the list's name.
  const followMoved = useCallback(
    (taskId: string, from: string, to: string) => {
      setTimeout(() => {
        const next = phone && from !== to ? document.querySelector<HTMLElement>('header nav [aria-current="true"]') : document.querySelector<HTMLElement>(`[data-slip="${taskId}"]`);
        next?.focus();
      }, 60);
    },
    [phone],
  );

  const setDrawer = useUi((s) => s.setDrawer);
  const newTask = () => setNewTaskOpen(true);
  const ready = status === 'ready';

  return (
    <div className={styles.board}>
      <BoardHeader
        workspaceId={workspaceId}
        boardId={boardId}
        view={view}
        canEdit={canEdit}
        isAdmin={isAdmin}
        readOnly={role === 'viewer'}
        filters={filters}
        members={members}
        labels={labels}
        me={userId}
        matching={matching}
        searchRef={searchRef}
        lists={ordered}
        counts={counts}
        currentList={currentList}
        onPickList={pickList}
        onNewTask={newTask}
        onOpenMenu={() => setDrawer(true)}
        onInvite={() => setInviteOpen(true)}
        onArchiveBoard={() => setArchiveOpen(true)}
        onRenameBoard={() => setRenameOpen(true)}
        onShortcuts={() => setHelpOpen(true)}
      />
      <div className="visually-hidden" aria-live="polite">
        {note}
      </div>
      {board?.archived ? (
        <div className={styles.notice} role="status">
          {t('board.archivedNotice')}
          {isAdmin ? (
            <Button size="small" onClick={() => void boardStore.getState().setBoardArchived(false)}>
              {t('board.restore')}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className={styles.content}>
        {status === 'loading' || status === 'idle' ? (
          <div className={columns.columns} data-testid="columns-loading" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className={columns.column}>
                <div className={columns.head} />
                <div className={columns.body}>
                  <SlipSkeleton count={3 - i} />
                </div>
              </div>
            ))}
          </div>
        ) : status === 'missing' ? (
          <div className={styles.blank}>
            <EmptyState title={t('board.missingTitle')}>
              {rich('board.missingBody', {
                link: (
                  <a href={`/w/${workspaceId}`} className={styles.inlineLink}>
                    {t('board.missingLink')}
                  </a>
                ),
              })}
            </EmptyState>
          </div>
        ) : status === 'error' ? (
          <div className={styles.blank}>
            <ErrorState message={loadError ?? t('board.loadFailed')} onRetry={() => void boardStore.getState().reload()} />
          </div>
        ) : view === 'list' ? (
          <ListView workspaceId={workspaceId} boardId={boardId} filters={filters} canEdit={canEdit} onOpen={openPanel} selectedId={selectedId} onNewTask={newTask} />
        ) : view === 'archive' ? (
          <ArchiveView workspaceId={workspaceId} boardId={boardId} canEdit={canEdit} onOpen={openPanel} selectedId={selectedId} />
        ) : (
          <Columns
            filters={filters}
            filtering={filtering}
            canEdit={canEdit}
            canMove={canEdit && !offline}
            members={members}
            labels={labels}
            selectedId={selectedId}
            onOpen={openPanel}
            onMove={setMoveId}
            announce={announce}
            startList={startList}
            onListInView={listInView}
          />
        )}
      </div>
      {phone && ready && canEdit && view !== 'archive' ? (
        <div className={styles.addBar}>
          <Button variant="primary" onClick={newTask}>
            <IconPlus size={14} /> {t('board.addTask')}
          </Button>
        </div>
      ) : null}
      {status === 'missing' ? null : children}
      <NewTaskDialog open={newTaskOpen} onClose={() => setNewTaskOpen(false)} initialListId={phone && view === 'board' ? currentList : null} />
      <MoveDialog taskId={moveId} onClose={() => setMoveId(null)} onMoved={followMoved} />
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
      <RenameBoardDialog open={renameOpen} onClose={() => setRenameOpen(false)} />
      <ArchiveBoardDialog open={archiveOpen} onClose={() => setArchiveOpen(false)} workspaceId={workspaceId} />
      {isAdmin ? <InviteDialog open={inviteOpen} onClose={() => setInviteOpen(false)} workspaceId={workspaceId} boardId={boardId} /> : null}
    </div>
  );
}
