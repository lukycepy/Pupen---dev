'use client';

/* eslint-disable @next/next/no-img-element -- krátkodobý podepsaný odkaz z privátního bucketu */
import React, { useEffect, useState } from 'react';
import { authFetch } from '@/lib/auth-fetch';

let cached: { userId: string; url: string | null } | null = null;

/** Profilová fotka přihlášeného uživatele, jinak iniciály. Načítá vlastní odkaz z /api/members/avatar. */
export default function UserAvatar({ userId, text, className }: { userId: string; text: string; className: string }) {
  const [url, setUrl] = useState<string | null>(cached?.userId === userId ? cached.url : null);
  useEffect(() => {
    if (cached?.userId === userId) return;
    let alive = true;
    authFetch<{ url: string | null }>('/api/members/avatar')
      .then((r) => {
        cached = { userId, url: r.url };
        if (alive) setUrl(r.url);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [userId]);
  return (
    <span className={`${className} overflow-hidden`} aria-hidden="true">
      {url ? <img src={url} alt="" className="h-full w-full object-cover" onError={() => setUrl(null)} /> : text}
    </span>
  );
}
