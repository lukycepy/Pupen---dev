# Doručitelnost e-mailu (SPF, DKIM, DMARC, PTR)

Odesílá se přes Mailcow (`mail.pupen.org`, viz `docs/provoz-vps.md`). Bez těchto záznamů končí e-maily ve spamu.

## DNS (Cloudflare, vše „DNS only“, ne proxy)
| Typ | Název | Hodnota |
|---|---|---|
| A | `mail` | IP VPS (Contabo) |
| MX | `@` | `mail.pupen.org` (priorita 10) |
| TXT | `@` | `v=spf1 mx a:mail.pupen.org -all` |
| TXT | `dkim._domainkey` | veřejný klíč z Mailcow (System → Configuration → ARC/DKIM keys → selektor `dkim`, 2048 bit) |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:dmarc@pupen.org; fo=1` (po týdnu bez problémů `p=quarantine`, pak `p=reject`) |

## Contabo (PTR / reverzní DNS)
1. Customer panel → VPS → IP adresy → Reverse DNS → nastavit `mail.pupen.org` pro IPv4 (a IPv6).
2. PTR musí odpovídat A záznamu `mail` a HELO hostiteli Mailcow.

## Hlavičky
- `From`: `info@pupen.org` (shoduje se s doménou SPF/DKIM), `Return-Path` stejná doména.
- Hromadné e-maily mají `List-Unsubscribe` (newsletter) a odkaz pro odhlášení.

## Ověření
- `dig +short TXT pupen.org`, `dig +short TXT dkim._domainkey.pupen.org`, `dig -x <IP>`.
- Testovací e-mail na mail-tester.com nebo Gmail → „Zobrazit originál“ (SPF/DKIM/DMARC = PASS).
- Sandbox: `MAIL_SANDBOX_REDIRECT` nebo `MAIL_SINK_HOST`, ať se z testů nic nedoručí skutečným lidem.
