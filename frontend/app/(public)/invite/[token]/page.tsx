import { Invite } from '@/components/auth/Invite';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('meta.invite') };
}

/** For links from before. The ones made now have the token behind #, where no server sees it. */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <Invite fromPath={token} />;
}
