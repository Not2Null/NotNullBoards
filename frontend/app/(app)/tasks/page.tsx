import { MyTasks } from '@/components/home/MyTasks';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('meta.tasks') };
}

export default function MyTasksPage() {
  return <MyTasks />;
}
