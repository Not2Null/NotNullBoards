import { ResetForm } from '@/components/auth/Recovery';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('meta.reset') };
}

export default function ResetPasswordPage() {
  return <ResetForm />;
}
