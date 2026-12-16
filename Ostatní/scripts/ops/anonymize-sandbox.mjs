/**
 * Maskuje osobní údaje v kopii produkční DB na sandboxu (SEC-032).
 *   SANDBOX_DATABASE_URL=... node Ostatní/scripts/ops/anonymize-sandbox.mjs --yes
 * Záměrně nečte DATABASE_URL a odmítne běžet, když je adresa shodná s produkční.
 */
import pg from 'pg';

const url = process.env.SANDBOX_DATABASE_URL;
if (!url || url === process.env.DATABASE_URL_PROD || !process.argv.includes('--yes')) {
  console.error('Nastav SANDBOX_DATABASE_URL (jinou než produkční) a potvrď --yes.');
  process.exit(2);
}

// Všechny textové sloupce s e-mailem nebo telefonem ve schématu public a e-maily v auth.users.
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  await client.query('begin');
  await client.query("set local session_replication_role = 'replica'");
  const { rows } = await client.query(`select table_name, column_name from information_schema.columns
    where table_schema = 'public' and data_type = 'text' and column_name ~ '(^|_)(email|phone)$'`);
  for (const { table_name: t, column_name: c } of rows) {
    const value = c.endsWith('email') ? `'anon-' || substr(md5("${c}"), 1, 12) || '@example.invalid'` : `'000000000'`;
    await client.query(`update public."${t}" set "${c}" = ${value} where coalesce("${c}", '') <> ''`);
  }
  await client.query("update auth.users set email = 'anon-' || substr(md5(email), 1, 12) || '@example.invalid', phone = null, raw_user_meta_data = '{}'::jsonb where email is not null");
  await client.query('commit');
  console.log(`Zamaskováno sloupců: ${rows.length} + auth.users`);
} catch (error) {
  await client.query('rollback');
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
