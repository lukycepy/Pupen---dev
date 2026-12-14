import { Suspense } from 'react';
import type { Metadata } from 'next';
import { getDictionary } from '@/lib/get-dictionary';
import LoginForm from './LoginForm';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.auth.login.metaTitle, robots: { index: false, follow: false } };
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
