import { Account } from '@/components/account/Account';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('meta.account') };
}

export default function AccountPage() {
  return <Account />;
}
