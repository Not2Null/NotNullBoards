import { ForgotForm } from '@/components/auth/Recovery';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('meta.forgot') };
}

export default function ForgotPasswordPage() {
  return <ForgotForm />;
}
