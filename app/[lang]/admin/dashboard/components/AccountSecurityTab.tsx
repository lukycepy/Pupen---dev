'use client';

import React from 'react';
import dynamic from 'next/dynamic';

const SecuritySettingsPanel = dynamic<{ lang: string }>(() => import('@/app/[lang]/clen/components/SecuritySettingsPanel'), { ssr: false });

/** Admin → Zabezpečení účtu: stejné nastavení 2FA (TOTP), Passkeys a aktivních přihlášení jako v členské sekci. */
export default function AccountSecurityTab({ lang }: { lang: string }) {
  return <SecuritySettingsPanel lang={lang} />;
}
