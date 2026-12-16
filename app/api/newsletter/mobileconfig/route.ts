/** Konfigurační profil pošty @pupen.org pro Apple zařízení (COM-024). Neobsahuje žádné údaje účtu, zařízení si je vyžádá. */
export async function GET() {
  const host = 'mail.pupen.org';
  const entry = (key: string, value: string) => `<key>${key}</key>${value}`;
  const str = (v: string) => `<string>${v}</string>`;
  const account = [
    entry('PayloadType', str('com.apple.mail.managed')),
    entry('PayloadVersion', '<integer>1</integer>'),
    entry('PayloadIdentifier', str('org.pupen.mail.account')),
    entry('PayloadUUID', str('6f1c2b9e-3d41-4a7e-9b0a-2f5d8c4e1a11')),
    entry('EmailAccountType', str('EmailTypeIMAP')),
    entry('EmailAccountDescription', str('Pupen')),
    entry('IncomingMailServerHostName', str(host)),
    entry('IncomingMailServerPortNumber', '<integer>993</integer>'),
    entry('IncomingMailServerUseSSL', '<true/>'),
    entry('IncomingMailServerAuthentication', str('EmailAuthPassword')),
    entry('OutgoingMailServerHostName', str(host)),
    entry('OutgoingMailServerPortNumber', '<integer>465</integer>'),
    entry('OutgoingMailServerUseSSL', '<true/>'),
    entry('OutgoingMailServerAuthentication', str('EmailAuthPassword')),
  ].join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>PayloadContent</key><array><dict>${account}</dict></array>${entry('PayloadDisplayName', str('Pupen e-mail'))}${entry('PayloadIdentifier', str('org.pupen.mail'))}${entry('PayloadType', str('Configuration'))}${entry('PayloadUUID', str('b7a4d2c8-5e19-4f63-8a2d-91c0e7f4b322'))}${entry('PayloadVersion', '<integer>1</integer>')}</dict></plist>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/x-apple-aspen-config', 'Content-Disposition': 'attachment; filename="pupen.mobileconfig"' } });
}
