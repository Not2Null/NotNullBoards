import { Start } from '@/components/workspace/Start';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('meta.start') };
}

export default function StartPage() {
  return <Start />;
}
