'use client';

import { useEffect } from 'react';
import { keepOffline } from '@/lib/offline-store';

export default function KeepOffline({ title, image }: { title: string; image: string }) {
  useEffect(() => {
    if (image) keepOffline({ url: window.location.pathname, title, image });
  }, [title, image]);
  return null;
}
