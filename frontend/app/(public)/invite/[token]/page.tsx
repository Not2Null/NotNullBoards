import { Invite } from '@/components/auth/Invite';

export const metadata = { title: 'Invitation' };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <Invite token={token} />;
}
