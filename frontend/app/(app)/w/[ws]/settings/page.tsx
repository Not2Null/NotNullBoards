import { WorkspaceSettings } from '@/components/workspace/WorkspaceSettings';

export const metadata = { title: 'Workspace settings' };

export default async function SettingsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <WorkspaceSettings workspaceId={ws} />;
}
