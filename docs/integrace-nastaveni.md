# Stav integrací: co je potřeba doplnit do `.env.local`

Stránka Stav integrací (Admin → Integrace) bere integraci jako nastavenou, když jsou v `.env.local` vyplněné proměnné z tabulky. Hodnoty se nikdy nezobrazují.

Porovnání s předchozím webem (`pupen-app`, `/var/www/pupen.org`, 17. 12. 2026): jeho soubory `.env`, `.env.local` a `pupen.env` žádnou z těchto proměnných neobsahují (jen Supabase, `CRON_SECRET`, `GOOGLE_AI_API_KEY`, `APPS_DATA_DIR`), takže se nemělo co převzít. `.env` v `/opt/pupen-sandbox/supabase` má jen lokální atrapu SMTP pro Supabase Auth (`supabase-mail`), kterou nelze použít.

| Integrace | Proměnné | Poznámka |
|---|---|---|
| SMTP | `SMTP_HOST`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | Schránka v Mailcow (na tomto VPS běží). `EMAIL_FROM` už nastaveno. |
| Mailcow | `MAILCOW_API_URL`, `MAILCOW_API_KEY`, `MAIL_WEBMAIL_URL` | API klíč se vytváří v administraci Mailcow. |
| Fio API | `FIO_API_TOKEN` | Token z internetového bankovnictví Fio (jen ke čtení). |
| Bankovní e-maily | `FIN_IMAP_HOST` (+ `FIN_IMAP_USER`, `FIN_IMAP_PASS`) | Schránka, kam banka posílá avíza. |
| Schránka `info@` | `INBOX_IMAP_HOST` (+ `INBOX_IMAP_USER`, `INBOX_IMAP_PASS`) | |
| Sentry | `SENTRY_DSN` nebo `NEXT_PUBLIC_SENTRY_DSN` | |
| Turnstile | `TURNSTILE_SECRET_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Obě hodnoty z Cloudflare. |
| Facebook | `META_PAGE_ID`, `META_PAGE_TOKEN` | |
| Telegram | `TELEGRAM_BOT_TOKEN` | |
| Cloudflare | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ZONE_ID` | |
| Zálohy mimo server | `BACKUP_KEY`, `BACKUP_RCLONE_REMOTE` | |

Po doplnění: `pm2 restart pupen-sandbox --update-env`.
