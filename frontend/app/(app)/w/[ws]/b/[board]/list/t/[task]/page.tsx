import { TaskPanel } from '@/components/board/TaskPanel';

export default async function TaskPage({ params }: { params: Promise<{ ws: string; board: string; task: string }> }) {
  const { ws, board, task } = await params;
  return <TaskPanel key={task} taskId={task} workspaceId={ws} boardId={board} />;
}
