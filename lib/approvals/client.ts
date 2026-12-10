'use client';

import { supabase } from '@/lib/supabase';

export type ApprovalSourceIdClient = 'applications' | 'refunds' | 'blog' | 'comments' | 'reports';
export type ApprovalItemClient = { id: string; title: string; subtitle?: string | null; createdAt: string | null };
export type ApprovalSectionClient = {
  id: ApprovalSourceIdClient;
  module: string;
  tab: string;
  count: number;
  items: ApprovalItemClient[];
  error?: string | null;
};

export const APPROVALS_QUERY_KEY = ['admin_approvals'] as const;

export const APPROVAL_SECTION_LABELS: Record<ApprovalSourceIdClient, { cs: string; en: string }> = {
  applications: { cs: 'Členské přihlášky', en: 'Membership applications' },
  refunds: { cs: 'Žádosti o refundaci', en: 'Refund requests' },
  blog: { cs: 'Články k moderaci', en: 'Articles to moderate' },
  comments: { cs: 'Komentáře k moderaci', en: 'Comments to moderate' },
  reports: { cs: 'Nahlášený obsah', en: 'Reported content' },
};

export async function fetchApprovals(countsOnly = false): Promise<{ total: number; sections: ApprovalSectionClient[] }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Unauthorized');
  const res = await fetch(`/api/admin/approvals${countsOnly ? '?counts=1' : ''}`, { headers: { Authorization: `Bearer ${token}` } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || 'Error');
  return { total: Number(json?.total || 0), sections: Array.isArray(json?.sections) ? json.sections : [] };
}
