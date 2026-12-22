import { Invite } from '@/components/auth/Invite';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('meta.invite') };
}

export default function InvitePage() {
  return <Invite />;
}
