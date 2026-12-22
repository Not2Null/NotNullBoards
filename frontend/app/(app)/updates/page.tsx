import { Updates } from '@/components/home/Updates';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('meta.updates') };
}

export default function UpdatesPage() {
  return <Updates />;
}
