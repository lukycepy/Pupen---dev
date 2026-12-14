import nodemailer from 'nodemailer';

/**
 * Minimální SMTP odesílání pro systémové e-maily (export audit logu).
 * Konfigurace: SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, EMAIL_FROM (viz .env.example).
 */
export function isMailerConfigured(): boolean {
  return !!process.env.SMTP_HOST && !!(process.env.EMAIL_FROM || process.env.SMTP_USER);
}

export async function sendMail(options: {
  to: string[];
  subject: string;
  text: string;
  attachments?: { filename: string; content: string; contentType: string }[];
}) {
  if (!isMailerConfigured()) throw new Error('SMTP není nakonfigurované');
  const port = Number(process.env.SMTP_PORT) || 465;
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
    tls: { rejectUnauthorized: process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false' },
  });
  await transport.sendMail({
    from: process.env.EMAIL_FROM || process.env.SMTP_USER,
    to: options.to.join(', '),
    subject: options.subject,
    text: options.text,
    attachments: options.attachments,
  });
}
