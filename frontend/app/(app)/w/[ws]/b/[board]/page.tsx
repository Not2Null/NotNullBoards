import { Suspense } from 'react';
import { BoardArrival } from '@/components/workspace/BoardArrival';

// The board itself is drawn by the layout. This route adds what only arriving on the board needs.
export default async function BoardPage({ params }: { params: Promise<{ ws: string; board: string }> }) {
  const { ws, board } = await params;
  return (
    <Suspense fallback={null}>
      <BoardArrival workspaceId={ws} boardId={board} />
    </Suspense>
  );
}
