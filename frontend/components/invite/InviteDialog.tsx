'use client';

import { Dialog } from '@/components/ui/Dialog';
import { useT } from '@/components/i18n/LocaleProvider';
import { InvitePanel } from './InvitePanel';

/** Invite people, from beside the faces on a board or anywhere else. With a board, the link leads there. */
export function InviteDialog({ open, onClose, workspaceId, boardId }: { open: boolean; onClose: () => void; workspaceId: string; boardId?: string }) {
  const { t } = useT();
  return (
    <Dialog open={open} onClose={onClose} title={t('invite.title')}>
      {/* Mounted only while open, so every opening reads the links afresh and shows no old one. */}
      {open ? <InvitePanel workspaceId={workspaceId} boardId={boardId} /> : null}
    </Dialog>
  );
}
