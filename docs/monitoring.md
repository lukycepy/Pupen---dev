# Externí monitoring

Interní stav je v Admin → Integrace a na `/cs/stav`. Aby vás upozornil i při pádu celého serveru, je potřeba **externí** hlídač.

## UptimeRobot / BetterStack (zdarma)
1. Nový monitor typu HTTP(s), URL `https://pupen.org/api/health`, interval 5 min.
2. Podmínka úspěchu: HTTP 200 a text `"status":"ok"` (`degraded` = web běží, ale Auth nebo disk mají problém; 503 = databáze nedostupná).
3. Upozornění: e-mail správce (a volitelně Telegram). Druhý monitor na `https://pupen.org/cs`.
4. Veřejná stavová stránka: `status.pupen.org` (viz `docs/status-pupen-org.md`).

Sandbox je za IP whitelistem, externí monitoring tam nefunguje; použijte `npm run smoke` na serveru.
