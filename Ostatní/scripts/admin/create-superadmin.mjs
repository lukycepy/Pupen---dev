import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createClient } from '@supabase/supabase-js';

function parseDotEnv(text) {
  const out = {};
  for (const raw of String(text || '').split(/\r?\n/g)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key) out[key] = value;
  }
  return out;
}

function loadEnvFromFile(filePath) {
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    const vars = parseDotEnv(text);
    for (const [k, v] of Object.entries(vars)) {
      if (process.env[k] == null || process.env[k] === '') process.env[k] = String(v);
    }
  } catch {}
}

const root = process.cwd();
loadEnvFromFile(path.join(root, '.env'));
loadEnvFromFile(path.join(root, '.env.local'));

const args = process.argv.slice(2);
const emailArgIdx = args.findIndex((a) => a === '--email');
const email = emailArgIdx >= 0 ? String(args[emailArgIdx + 1] || '').trim() : '';
if (!email) {
  console.error('Missing --email');
  process.exit(2);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error('Missing env NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(2);
}

const supabase = createClient(url, serviceKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

// v3 (migrace 002_auth_rbac): roli určuje sloupec `role`, superadmin má přístup ke všem modulům automaticky.
const superadminProfile = {
  role: 'superadmin',
  is_active: true,
};

async function findUserIdByEmail(targetEmail) {
  const perPage = 200;
  for (let page = 1; page <= 10; page += 1) {
    const res = await supabase.auth.admin.listUsers({ page, perPage });
    if (res.error) throw res.error;
    const user = (res.data?.users || []).find((u) => String(u.email || '').toLowerCase() === targetEmail.toLowerCase());
    if (user?.id) return user.id;
    if (!res.data?.users?.length || res.data.users.length < perPage) return null;
  }
  return null;
}

async function ensureSuperadminProfile(userId) {
  const { error } = await supabase
    .from('profiles')
    .update({
      email,
      ...superadminProfile,
    })
    .eq('id', userId);
  if (error) throw error;
}

async function main() {
  let userId = await findUserIdByEmail(email);

  if (!userId) {
    const invite = await supabase.auth.admin.inviteUserByEmail(email);
    if (invite.error) throw invite.error;
    userId = invite.data?.user?.id || null;
  }

  if (!userId) {
    console.error('Could not resolve user id');
    process.exit(1);
  }

  await ensureSuperadminProfile(userId);
  console.log(JSON.stringify({ ok: true, email }, null, 2));
}

main().catch((e) => {
  console.error(e?.message || String(e));
  process.exit(1);
});

