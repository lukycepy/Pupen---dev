/**
 * Zašifruje zálohy (AES-256-GCM) a nahraje je mimo VPS přes rclone (AUT-021/022).
 * Potřebuje BACKUP_KEY (64 hex znaků) a BACKUP_RCLONE_REMOTE (např. disk:pupen-zalohy); bez nich nic nedělá.
 * Dešifrování: node Ostatní/scripts/ops/backup-encrypt.mjs --decrypt soubor.enc vystup
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const { BACKUP_KEY = '', BACKUP_RCLONE_REMOTE = '' } = process.env;
const [flag, input, output] = process.argv.slice(2);
const key = Buffer.from(BACKUP_KEY, 'hex');

if (flag === '--decrypt') {
  const data = fs.readFileSync(input);
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(data.length - 16));
  fs.writeFileSync(output, Buffer.concat([decipher.update(data.subarray(12, data.length - 16)), decipher.final()]));
} else if (key.length !== 32 || !BACKUP_RCLONE_REMOTE) {
  console.log('Šifrovaný přenos mimo VPS není nastavený (BACKUP_KEY, BACKUP_RCLONE_REMOTE), přeskakuji.');
} else {
  const root = process.env.BACKUP_DIR || path.join('ops', 'backup-artifacts');
  const out = path.join(root, 'encrypted');
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (path.join(dir, e.name) === out ? [] : walk(path.join(dir, e.name))) : [path.join(dir, e.name)]));
  for (const file of walk(root)) {
    const target = `${path.join(out, path.relative(root, file))}.enc`;
    if (fs.existsSync(target)) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(fs.readFileSync(file)), cipher.final()]);
    fs.writeFileSync(target, Buffer.concat([iv, body, cipher.getAuthTag()]));
  }
  const res = spawnSync('rclone', ['copy', out, BACKUP_RCLONE_REMOTE], { stdio: 'inherit' });
  process.exit(res.status ?? 1);
}
