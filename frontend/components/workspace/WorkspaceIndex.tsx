'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { lastBoard } from '@/lib/remember';
import { useSession } from '@/lib/session-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { Page } from '@/components/shell/Page';
import { NewBoardInline } from './NewBoardInline';
import { useT } from '@/components/i18n/LocaleProvider';

/** /w/:ws without a board: open the board looked at last, or the first, or offer to create one. */
export function WorkspaceIndex({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const { t } = useT();
  const status = useSession((s) => s.status);
  const userId = useSession((s) => s.user?.id ?? null);
  const ref = useSession((s) => s.workspaces.find((w) => w.id === workspaceId));
  const entry = useWorkspaces((s) => s.byId[workspaceId]);
  const load = useWorkspaces((s) => s.load);
  const known = !!ref;
  const boards = (entry?.data?.boards ?? []).filter((b) => !b.archived);

  useEffect(() => {
    if (status === 'authed' && known && !entry) void load(workspaceId);
  }, [status, known, entry, load, workspaceId]);

  useEffect(() => {
    if (boards.length === 0 || !userId) return;
    const last = lastBoard.get(userId);
    const open = boards.find((b) => b.id === last?.board) ?? boards[0]!;
    router.replace(`/w/${workspaceId}/b/${open.id}`);
  }, [boards, router, userId, workspaceId]);

  const title = entry?.data?.workspace.name ?? ref?.name ?? '';

  if (status === 'authed' && !known) {
    return (
      <Page title={t('workspace.notFound')}>
        <EmptyState title={t('workspace.notFound')} action={<Button onClick={() => router.push('/start')}>{t('workspace.go')}</Button>}>
          {t('workspace.notFoundBody')}
        </EmptyState>
      </Page>
    );
  }
  if (entry?.error && !entry.data) {
    return (
      <Page title={<bdi>{title}</bdi>}>
        <ErrorState message={entry.error} onRetry={() => void load(workspaceId)} />
      </Page>
    );
  }
  if (entry?.data && boards.length === 0) {
    return (
      <Page title={<bdi className="cut">{title}</bdi>} sub={t(ref?.role === 'viewer' ? 'workspace.noBoardsViewer' : 'workspace.noBoardsBody')}>
        {ref?.role === 'viewer' ? <p>{t('workspace.noBoards')}</p> : <NewBoardInline workspaceId={workspaceId} />}
      </Page>
    );
  }
  return (
    <Page title={<bdi className="cut">{title}</bdi>}>
      <Skeleton rows={3} label={t('workspace.openingBoard')} />
    </Page>
  );
}
