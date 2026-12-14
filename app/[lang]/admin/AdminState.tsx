'use client';

import Link from 'next/link';
import { AlertTriangle, Lock, UserX } from 'lucide-react';
import { useDictionary, useLang } from '@/app/context/DictionaryContext';
import { primaryButtonClass } from '@/app/components/ui/formStyles';

/** Stavová obrazovka administrace: bez oprávnění, deaktivovaný účet, nebo chyba serveru. */
export default function AdminState({ kind }: { kind: 'forbidden' | 'inactive' | 'error' }) {
  const lang = useLang();
  const t = useDictionary().admin.states;
  const Icon = kind === 'forbidden' ? Lock : kind === 'inactive' ? UserX : AlertTriangle;
  const title = kind === 'forbidden' ? t.forbiddenTitle : kind === 'inactive' ? t.inactiveTitle : t.errorTitle;
  const text = kind === 'forbidden' ? t.forbiddenText : kind === 'inactive' ? t.inactiveText : t.errorText;

  return (
    <div className="min-h-[70vh] bg-white px-4 py-16 dark:bg-black">
      <div className="mx-auto max-w-lg rounded-[2.5rem] border-2 border-black bg-white p-10 text-center dark:border-white dark:bg-black" data-testid={`admin-state-${kind}`}>
        <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl border-2 border-black dark:border-white">
          <Icon className="text-green-600 dark:text-green-400" size={26} aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-black sm:text-3xl dark:text-white">{title}</h1>
        <p className="mt-3 text-sm font-medium text-stone-600 dark:text-stone-300">{text}</p>
        <Link href={`/${lang}`} className={`${primaryButtonClass} mt-8`}>
          {t.backHome}
        </Link>
      </div>
    </div>
  );
}
