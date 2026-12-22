import { ConfirmAddress } from '@/components/auth/Recovery';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('meta.confirm') };
}

export default function ConfirmAddressPage() {
  return <ConfirmAddress />;
}
