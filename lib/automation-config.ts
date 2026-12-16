import { jobOn, type AutomationConfig, type AutomationKey } from '@/lib/automation';
import { getServerSupabase } from '@/lib/supabase-server';

export const AUTOMATION_KEY = 'automation.config';

export async function loadAutomationConfig(): Promise<AutomationConfig> {
  const { data, error } = await getServerSupabase().from('site_settings').select('value').eq('key', AUTOMATION_KEY).maybeSingle();
  if (error) throw error;
  return { jobs: {}, rules: [], ...((data?.value as Partial<AutomationConfig> | null) ?? {}) };
}

export async function automationModuleOn(): Promise<boolean> {
  const { data } = await getServerSupabase().from('module_settings').select('visibility').eq('module_key', 'automation').maybeSingle();
  return !!data && data.visibility !== 'hidden';
}

/** Zapnutý modul i konkrétní úloha; chyba = vypnuto. */
export async function automationActive(key: AutomationKey): Promise<boolean> {
  try {
    return (await automationModuleOn()) && jobOn(await loadAutomationConfig(), key);
  } catch {
    return false;
  }
}
