// SEC-044: typy tabulek generované přímo z databáze do lib/database.types.ts (jen čte information_schema).
// Spuštění: npm run db:types [-- --staging|--prod]
const fs = require('fs');
const path = require('path');
const { withClient, getEnvFromArgs } = require('./utils');

const TYPES = { uuid: 'string', text: 'string', 'character varying': 'string', date: 'string', 'timestamp with time zone': 'string', 'timestamp without time zone': 'string', 'time without time zone': 'string', boolean: 'boolean', smallint: 'number', integer: 'number', bigint: 'number', numeric: 'number', 'double precision': 'number', real: 'number', jsonb: 'Json', json: 'Json' };

async function main() {
  await withClient(getEnvFromArgs(process.argv.slice(2)), async (client) => {
    const { rows } = await client.query(
      "select table_name, column_name, data_type, udt_name, is_nullable from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position",
    );
    const tables = new Map();
    for (const r of rows) {
      const base = r.data_type === 'ARRAY' ? `${TYPES[{ _text: 'text', _uuid: 'uuid', _int4: 'integer' }[r.udt_name]] || 'unknown'}[]` : TYPES[r.data_type] || 'unknown';
      if (!tables.has(r.table_name)) tables.set(r.table_name, []);
      tables.get(r.table_name).push(`  ${r.column_name}: ${base}${r.is_nullable === 'YES' ? ' | null' : ''};`);
    }
    const name = (t) => t.replace(/(^|_)([a-z0-9])/g, (_, __, c) => c.toUpperCase()) + 'Row';
    const out = [
      '// Generováno skriptem Ostatní/scripts/db/gen-types.js; neupravuj ručně.',
      'export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };',
      '',
      ...[...tables].flatMap(([t, cols]) => [`export type ${name(t)} = {`, ...cols, '};', '']),
    ];
    fs.writeFileSync(path.join(process.cwd(), 'lib', 'database.types.ts'), out.join('\n'));
    console.log(`Zapsáno ${tables.size} tabulek do lib/database.types.ts`);
  });
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
