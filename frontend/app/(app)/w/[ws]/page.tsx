import { WorkspaceIndex } from '@/components/workspace/WorkspaceIndex';

export default async function WorkspacePage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <WorkspaceIndex workspaceId={ws} />;
}
