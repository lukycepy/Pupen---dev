import ModuleGate from '@/app/components/ModuleGate';
import { enforcePageModule } from '@/lib/site/modules-server';

export const dynamic = 'force-dynamic';

export default async function ModuleLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const visibility = await enforcePageModule('schranka_anon');
  return <ModuleGate visibility={visibility} lang={lang}>{children}</ModuleGate>;
}
