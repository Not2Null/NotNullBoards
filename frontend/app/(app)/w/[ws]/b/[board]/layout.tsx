import type { ReactNode } from 'react';
import { BoardShell } from '@/components/board/BoardShell';

export default async function BoardLayout({ children, params }: { children: ReactNode; params: Promise<{ ws: string; board: string }> }) {
  const { ws, board } = await params;
  return (
    <BoardShell workspaceId={ws} boardId={board}>
      {children}
    </BoardShell>
  );
}
