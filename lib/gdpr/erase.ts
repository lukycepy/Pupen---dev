import crypto from 'crypto';
import { getServerSupabase } from '@/lib/supabase-server';
import { REVOCABLE_CONSENTS, recordConsent } from '@/lib/gdpr/consents';

/**
 * Právo být zapomenut (čl. 17 GDPR): anonymizace osobních údajů uživatele.
 * Účetní a daňové doklady (billing_invoices) zůstávají beze změny – zákonná archivace
 * (zákon o účetnictví, čl. 17 odst. 3 písm. b GDPR). Objednávky zůstávají kvůli účetnictví,
 * ale bez kontaktních údajů.
 */
export async function anonymizeUserAccount(userId: string, email: string | null) {
  const sb = getServerSupabase();
  const mail = String(email || '').toLowerCase();
  const anonEmail = `deleted-${userId.slice(0, 8)}-${crypto.randomBytes(4).toString('hex')}@anonymized.invalid`;
  const ANON = 'Anonymizováno';
  const now = new Date().toISOString();
  const warnings: string[] = [];

  const step = async (name: string, q: PromiseLike<{ error: unknown }>) => {
    try {
      const r = await q;
      if (r.error) warnings.push(name);
    } catch {
      warnings.push(name);
    }
  };

  // 1) Profil – povinný krok.
  const prof = await sb
    .from('profiles')
    .update({
      email: anonEmail,
      first_name: 'Smazaný',
      last_name: 'uživatel',
      avatar_url: null,
      address: null,
      address_meta: null,
      address_validated_at: null,
      czu_email: null,
      czu_email_verified_at: null,
      admin_signature_data_url: null,
      ui_prefs: {},
      marketing_consent: false,
      marketing_consent_at: null,
      is_member: false,
      is_blocked: true,
      blocked_at: now,
      blocked_reason: 'gdpr_erased',
      updated_at: now,
    })
    .eq('id', userId);
  if (prof.error) throw prof.error;

  // 2) Tokeny, přihlašovací prostředky a čistě osobní data – smazat.
  await Promise.all([
    step('push_subscriptions', sb.from('push_subscriptions').delete().eq('user_id', userId)),
    step('user_passkeys', sb.from('user_passkeys').delete().eq('user_id', userId)),
    step('webauthn_challenges', sb.from('webauthn_challenges').delete().eq('user_id', userId)),
    step('user_login_aliases', sb.from('user_login_aliases').delete().eq('user_id', userId)),
    step('password_resets', sb.from('password_resets').delete().eq('user_id', userId)),
    step('czu_email_verifications', sb.from('czu_email_verifications').delete().eq('user_id', userId)),
    step('user_notifications', sb.from('user_notifications').delete().eq('user_id', userId)),
    step('dm_unread_reminders', sb.from('dm_unread_reminders').delete().eq('user_id', userId)),
    step('app_user_roles', sb.from('app_user_roles').delete().eq('user_id', userId)),
    step('site_page_permissions', sb.from('site_page_permissions').delete().eq('user_id', userId)),
    step('member_skills', sb.from('member_skills').delete().eq('user_id', userId)),
    step('freshman_mentee_requests', sb.from('freshman_mentee_requests').delete().eq('user_id', userId)),
    step('freshman_mentors', sb.from('freshman_mentors').delete().eq('user_id', userId)),
    step('member_admin_profile', sb.from('member_admin_profile').update({ phone: null }).eq('member_id', userId)),
    mail ? step('newsletter_subscriptions', sb.from('newsletter_subscriptions').delete().eq('email', mail)) : Promise.resolve(),
  ]);

  // 3) Záznamy potřebné pro evidenci/účetnictví – zachovat, ale bez osobních údajů.
  await Promise.all([
    step('merch_orders', sb.from('merch_orders').update({ customer_name: ANON, customer_email: anonEmail, note: null }).eq('user_id', userId)),
    step('inventory_loans', sb.from('inventory_loans').update({ borrower_name: ANON, borrower_contact: null }).eq('borrower_user_id', userId)),
    step('membership_applications_v2', sb.from('membership_applications_v2').update({ name: ANON, email: anonEmail, phone: null }).eq('user_id', userId)),
    step('member_applications', sb.from('member_applications').update({ first_name: ANON, last_name: ANON, email: anonEmail, phone: null }).eq('user_id', userId)),
    ...(mail
      ? [
          step('rsvp', sb.from('rsvp').update({ name: ANON, email: anonEmail, attendees: null, form_answers: null }).eq('email', mail)),
          step('event_orders', sb.from('event_orders').update({ buyer_name: ANON, buyer_email: anonEmail }).eq('buyer_email', mail)),
          step('merch_orders_mail', sb.from('merch_orders').update({ customer_name: ANON, customer_email: anonEmail, note: null }).eq('customer_email', mail)),
          step('member_applications_mail', sb.from('member_applications').update({ first_name: ANON, last_name: ANON, email: anonEmail, phone: null }).eq('email', mail)),
        ]
      : []),
  ]);

  // 4) Odvolání všech souhlasů (záznam zůstává jako doklad).
  for (const t of REVOCABLE_CONSENTS) await recordConsent(userId, t, false).catch(() => warnings.push(`consent_${t}`));

  // 5) Auth účet: anonymní e-mail, náhodné heslo, smazaná metadata a trvalý ban (nelze se znovu přihlásit).
  const auth = await sb.auth.admin.updateUserById(userId, {
    email: anonEmail,
    email_confirm: true,
    password: crypto.randomBytes(32).toString('base64url'),
    user_metadata: {},
    ban_duration: '876000h',
  });
  if (auth.error) throw auth.error;

  return { anonEmail, warnings };
}
