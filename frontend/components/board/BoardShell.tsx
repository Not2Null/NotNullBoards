'use client';

import { useCallback, useEffect, useRef, useState, Suspense, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useLiveSearchParams } from '@/lib/url-filters';
import { boardStore, useBoard } from '@/lib/board-store';
import { readFilters } from '@/lib/filters';
import { useSession } from '@/lib/session-store';
import { useUi } from '@/lib/ui-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, SlipSkeleton } from '@/components/ui/States';
import { BoardHeader } from './BoardHeader';
import { Columns } from './Columns';
import { ListView } from './ListView';
import { ArchiveView } from './ArchiveView';
import { ArchiveBoardDialog, HelpDialog, NewTaskDialog, RenameBoardDialog } from './BoardDialogs';
import styles from './board.module.css';
import { useT } from '@/components/i18n/LocaleProvider';
import { isFiltering } from '@/lib/filters';

type Props = { workspaceId: string; boardId: string; children: ReactNode };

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
  const filters = readFilters(sp);
  const filtering = isFiltering(filters);

  const { t, rich } = useT();
  const userId = useSession((s) => s.user?.id ?? null);
  const role = useSession((s) => s.workspaces.find((w) => w.id === workspaceId)?.role);
  const canEdit = role === 'owner' || role === 'admin' || role === 'member';
  const isAdmin = role === 'owner' || role === 'admin';

  const status = useBoard((s) => s.status);
  const loadError = useBoard((s) => s.loadError);
  const board = useBoard((s) => s.board);
  const labels = useWorkspaces((s) => s.byId[workspaceId]?.data?.labels) ?? [];
  const members = useWorkspaces((s) => s.byId[workspaceId]?.data?.members) ?? [];
  const wsLoaded = useWorkspaces((s) => !!s.byId[workspaceId]?.data);

  const view: 'board' | 'list' | 'archive' = /\/b\/[^/]+\/list(\/|$)/.test(pathname) ? 'list' : /\/b\/[^/]+\/archive(\/|$)/.test(pathname) ? 'archive' : 'board';
  const selectedId = pathname.match(/\/t\/([^/?]+)$/)?.[1] ?? null;

  const searchRef = useRef<HTMLInputElement>(null);
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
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

  const setDrawer = useUi((s) => s.setDrawer);

  return (
    <div className={styles.board}>
      <BoardHeader
        workspaceId={workspaceId}
        boardId={boardId}
        view={view}
        canEdit={canEdit}
        isAdmin={isAdmin}
        members={members}
        labels={labels}
        searchRef={searchRef}
        onNewTask={() => setNewTaskOpen(true)}
        onOpenMenu={() => setDrawer(true)}
        onArchiveBoard={() => setArchiveOpen(true)}
        onRenameBoard={() => setRenameOpen(true)}
        onShortcuts={() => setHelpOpen(true)}
      />
      <div className="visually-hidden" aria-live="polite">
        {note}
      </div>
      <div className={styles.content}>
        {status === 'loading' || status === 'idle' ? (
          <div style={{ padding: 'var(--s-4)' }} aria-busy="true">
            <div style={{ display: 'flex', gap: 'var(--s-3)' }}>
              {[0, 1, 2].map((i) => (
                <div key={i} style={{ flex: '0 0 var(--column-w)' }}>
                  <SlipSkeleton count={3 - i} />
                </div>
              ))}
            </div>
          </div>
        ) : status === 'missing' ? (
          <div style={{ padding: 'var(--s-6) var(--s-4)' }}>
            <EmptyState title={t('board.missingTitle')}>
              {rich('board.missingBody', {
                link: (
                  <a href={`/w/${workspaceId}`} style={{ textDecoration: 'underline' }}>
                    {t('board.missingLink')}
                  </a>
                ),
              })}
            </EmptyState>
          </div>
        ) : status === 'error' ? (
          <div style={{ padding: 'var(--s-6) var(--s-4)' }}>
            <ErrorState message={loadError ?? t('board.loadFailed')} onRetry={() => void boardStore.getState().reload()} />
          </div>
        ) : view === 'list' ? (
          <ListView workspaceId={workspaceId} boardId={boardId} filters={filters} canEdit={canEdit} onOpen={openPanel} selectedId={selectedId} onNewTask={() => setNewTaskOpen(true)} />
        ) : view === 'archive' ? (
          <ArchiveView workspaceId={workspaceId} boardId={boardId} canEdit={canEdit} onOpen={openPanel} selectedId={selectedId} />
        ) : (
          <Columns
            filters={filters}
            filtering={filtering}
            canEdit={canEdit}
            members={members}
            labels={labels}
            selectedId={selectedId}
            onOpen={openPanel}
            announce={announce}
          />
        )}
      </div>
      {status === 'missing' ? null : children}
      <NewTaskDialog open={newTaskOpen} onClose={() => setNewTaskOpen(false)} />
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
      <RenameBoardDialog open={renameOpen} onClose={() => setRenameOpen(false)} />
      <ArchiveBoardDialog open={archiveOpen} onClose={() => setArchiveOpen(false)} workspaceId={workspaceId} />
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
    </div>
  );
}
