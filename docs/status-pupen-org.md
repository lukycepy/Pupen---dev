# status.pupen.org: nasazení stavové stránky

Stránka je součást stejné aplikace. Požadavky na hostitele `status.*` proxy přepíše na `/status-site` (bez hlavní navigace).
Data: `GET /api/status` (200 vše v pořádku, 503 některá služba má výpadek) a `/api/health` (lehká kontrola DB).

## Nginx (ukázka)

```nginx
server {
    listen 443 ssl http2;
    server_name status.pupen.org;
    # certifikát: Cloudflare Origin nebo Let's Encrypt
    ssl_certificate     /etc/ssl/pupen/status.pupen.org.crt;
    ssl_certificate_key /etc/ssl/pupen/status.pupen.org.key;
    location / {
        proxy_pass http://127.0.0.1:3000;   # ostrá aplikace; sandbox 3001
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

## Cloudflare

1. DNS: záznam `A` (nebo `CNAME`) `status` → IP serveru, proxy zapnutá (oranžový mrak).
2. SSL/TLS: režim Full (strict).
3. Cache rule: neukládat `/api/*`.

## Proměnné

- `NEXT_PUBLIC_STATUS_URL=https://status.pupen.org`: na hlavním webu se pod `/stav` zobrazí odkaz.
- `STATUS_MAIL_HOST`, `STATUS_MAIL_PORT`: cíl kontroly pošty (výchozí `SMTP_HOST` nebo `smtp.pupen.org`, port 465).

## Externí monitoring

Samotný VPS nemůže ohlásit vlastní úplný výpadek. Nastav v UptimeRobot nebo BetterStack kontrolu HTTP na `https://pupen.org/api/health` (očekávej 200) a alert e-mailem.
