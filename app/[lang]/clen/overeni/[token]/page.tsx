import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BadgeCheck } from 'lucide-react';
import { PageShell } from '@/app/components/content/PageIntro';
import { formatDate } from '@/lib/content';
import { fmt } from '@/lib/format';
import { getDictionary, normalizeLocale } from '@/lib/get-dictionary';
import { MEMBER_CARD_TOKEN_RE } from '@/lib/members';
import { getModuleVisibility } from '@/lib/members-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { displayName } from '@/lib/real-name';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ lang: string; token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  const dict = await getDictionary(lang);
  return { title: dict.memberVerify.metaTitle, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

/**
 * Ověření digitálního členského průkazu (MEM-008) z QR kódu. Bez přihlášení: platí jen tajný token průkazu,
 * ověřený service rolí (vědomá výjimka z pravidla 7 jako u vstupenek). Ven jde jen jméno a datum členství
 * (CUST-002). Neplatný token, odebrané členství nebo skrytý modul members → 404.
 */
export default async function MemberVerifyPage({ params }: Props) {
  const { lang: rawLang, token } = await params;
  const lang = normalizeLocale(rawLang);
  if (!MEMBER_CARD_TOKEN_RE.test(token)) notFound();
  if ((await getModuleVisibility('members')) === 'hidden') notFound();

  let row: { full_name: string | null; username: string | null; member_since: string | null } | null = null;
  try {
    const { data, error } = await getServerSupabase()
      .from('profiles')
      .select('full_name, username, member_since')
      .eq('member_card_token', token)
      .eq('is_member', true)
      .eq('is_active', true)
      .maybeSingle();
    if (error) throw error;
    row = data;
  } catch (error) {
    console.error('[clen/overeni]', error instanceof Error ? error.message : error);
  }
  if (!row) notFound();

  const t = (await getDictionary(lang)).memberVerify;
  const name = displayName(row);
  return (
    <PageShell narrow>
      <section className="space-y-5 rounded-[2.5rem] border-2 border-green-600 bg-green-50 p-8 text-center sm:p-12 dark:border-green-500 dark:bg-green-950">
        <p className="text-xs font-bold uppercase tracking-widest text-green-700 dark:text-green-400">{t.badge}</p>
        <BadgeCheck size={64} className="mx-auto text-green-600 dark:text-green-400" aria-hidden="true" />
        <h1 className="text-3xl font-extrabold tracking-tight text-black sm:text-5xl dark:text-white">{t.validTitle}</h1>
        <p className="text-lg font-bold text-black dark:text-white">{fmt(t.validText, { name })}</p>
        {row.member_since ? <p className="font-medium text-stone-700 dark:text-stone-300">{fmt(t.since, { date: formatDate(row.member_since, lang, { dateStyle: 'long' }) })}</p> : null}
        <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{fmt(t.checkedAt, { date: formatDate(new Date().toISOString(), lang) })}</p>
      </section>
    </PageShell>
  );
}
