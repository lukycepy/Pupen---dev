/** Seznam naplánovaných úloh pro diagnostiku (DEV-039). */
export const CRON_JOBS = ['audit-retention', 'content-retention', 'events-retention', 'voting', 'events-notifications', 'trustbox', 'tasks', 'partners', 'inventory', 'finance', 'shop', 'office', 'newsletter', 'analytics', 'automation', 'community', 'integrations', 'admin-tools', 'calendar-notify', 'member-lifecycle', 'wallet'] as const;

export function cronJobsList(runs: { job: string; last_run_at: string; ok: boolean }[]) {
  const all = [...new Set<string>([...CRON_JOBS, ...runs.map((r) => r.job)])];
  return all.map((job) => {
    const run = runs.find((r) => r.job === job);
    return { job, last: run?.last_run_at ?? null, ok: run?.ok ?? null };
  });
}
