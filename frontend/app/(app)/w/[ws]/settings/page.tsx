import { WorkspaceSettings } from '@/components/workspace/WorkspaceSettings';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('meta.settings') };
}

export default async function SettingsPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  return <WorkspaceSettings workspaceId={ws} />;
}
