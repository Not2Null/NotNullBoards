'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useSession } from '@/lib/session-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { NewBoardInline } from './NewBoardInline';
import styles from './workspace.module.css';
import { useT } from '@/components/i18n/LocaleProvider';

/** /w/:ws without a board: open the first board, or explain that there are none and offer to create one. */
export function WorkspaceIndex({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const { t } = useT();
  const status = useSession((s) => s.status);
  const known = useSession((s) => s.workspaces.some((w) => w.id === workspaceId));
  const entry = useWorkspaces((s) => s.byId[workspaceId]);
  const load = useWorkspaces((s) => s.load);
  const boards = (entry?.data?.boards ?? []).filter((b) => !b.archived);

  useEffect(() => {
    if (status === 'authed' && known && !entry) void load(workspaceId);
  }, [status, known, entry, load, workspaceId]);

  useEffect(() => {
    if (boards.length > 0) router.replace(`/w/${workspaceId}/b/${boards[0]!.id}`);
  }, [boards, router, workspaceId]);

  if (status === 'authed' && !known) {
    return (
      <div className={styles.page}>
        <EmptyState title={t('workspace.notFound')} action={<Button onClick={() => router.push('/start')}>{t('workspace.go')}</Button>}>
          {t('workspace.notFoundBody')}
        </EmptyState>
      </div>
    );
  }
  if (entry?.error && !entry.data) {
    return (
      <div className={styles.page}>
        <ErrorState message={entry.error} onRetry={() => void load(workspaceId)} />
      </div>
    );
  }
  if (entry?.data && boards.length === 0) {
    return (
      <div className={styles.page} style={{ maxWidth: 560 }}>
        <EmptyState title={t('workspace.noBoards')} action={<NewBoardInline workspaceId={workspaceId} />}>
          {t('workspace.noBoardsBody')}
        </EmptyState>
      </div>
    );
  }
  return (
    <div className={styles.page}>
      <Skeleton rows={3} label={t('workspace.openingBoard')} />
    </div>
  );
}
