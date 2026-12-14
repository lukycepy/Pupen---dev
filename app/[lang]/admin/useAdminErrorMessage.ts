'use client';

import { useDictionary } from '@/app/context/DictionaryContext';
import { ApiError } from '@/lib/auth-fetch';

/** Přeloží chybu z /api/admin/* (kód v `{ error }`) na text ze slovníku. */
export function useAdminErrorMessage() {
  const errors = useDictionary().admin.errors as Record<string, string>;
  return (error: unknown) => {
    const code = error instanceof ApiError ? error.code : 'server_error';
    return errors[code] ?? errors.server_error;
  };
}
