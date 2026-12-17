import { Suspense } from 'react';
import type { Metadata } from 'next';
import { getDictionary } from '@/lib/get-dictionary';
import ResetPasswordForm from './ResetPasswordForm';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.auth.reset.metaTitle, robots: { index: false, follow: false } };
}

export default function ResetPasswordPage() {
  return (
    // min-h drží patičku pod obrazovkou, než se formulář vykreslí (CLS, DEV-009).
    <div className="min-h-screen">
      <Suspense fallback={null}>
        <ResetPasswordForm />
      </Suspense>
    </div>
  );
}
