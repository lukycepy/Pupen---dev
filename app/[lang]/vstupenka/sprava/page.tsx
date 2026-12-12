import { enforcePageModule } from '@/lib/site/modules-server';
import ManageRegistrationClient from './ManageRegistrationClient';

export const dynamic = 'force-dynamic';

export default async function ManageRegistrationPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  await enforcePageModule('ticketing_pro');
  return <ManageRegistrationClient lang={lang === 'en' ? 'en' : 'cs'} />;
}
