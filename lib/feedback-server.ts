import { createHmac, randomBytes } from 'node:crypto';
import { pollSecret } from '@/lib/polls-server';

export const FEEDBACK_COOKIE = 'pupen_fb_device';

export function feedbackKey(articleId: string, deviceToken: string): string | null {
  const secret = pollSecret();
  if (!secret) return null;
  return createHmac('sha256', secret).update(`feedback:${articleId}:${deviceToken}`).digest('hex');
}

export function newFeedbackToken(): string {
  return randomBytes(32).toString('hex');
}
