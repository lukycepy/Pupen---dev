import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import TokenAction from '../../TokenAction';
import { TOKEN_RE } from '@/lib/newsletter-server';

export const metadata: Metadata = { robots: { index: false }, referrer: 'no-referrer' };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) notFound();
  return <TokenAction kind="unsubscribe" token={token} />;
}
