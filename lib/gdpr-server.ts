import type { AuthContext } from '@/lib/auth';
import { getServerSupabase } from '@/lib/supabase-server';

/**
 * GDPR samoobsluha (SEC-013 export, SEC-014 výmaz). Service role, volat jen po requireUser() a jen pro
 * vlastní účet (ctx.user.id). Funkce nikdy neberou id z požadavku.
 */

const MAX_ROWS = 5000;

type Row = Record<string, unknown>;

async function rows(promise: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : []) as Row[];
}

const REG_COLUMNS =
  'id, full_name, email, phone, custom_answers, status, payment_status, amount_czk, variable_symbol, lang, paid_at, cancelled_at, checked_in_at, gdpr_consent_at, created_at, event:events(title_cs, title_en, starts_at)';

/** Registrace účtu: podle user_id i podle e-mailu účtu (registrace bez přihlášení, EVT-038). */
async function loadRegistrations(uid: string, email: string): Promise<Row[]> {
  const supabase = getServerSupabase();
  const [byUser, byEmail] = await Promise.all([
    rows(supabase.from('event_registrations').select(REG_COLUMNS).eq('user_id', uid).is('anonymized_at', null).limit(MAX_ROWS)),
    email ? rows(supabase.from('event_registrations').select(REG_COLUMNS).ilike('email', email.replace(/[%_\\]/g, '')).is('anonymized_at', null).limit(MAX_ROWS)) : Promise.resolve([]),
  ]);
  const seen = new Set<unknown>();
  return [...byUser, ...byEmail]
    .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
    .map(({ id: _id, ...rest }) => {
      void _id;
      return rest;
    });
}

/**
 * Všechna osobní data účtu v jednom JSON (čl. 15 a 20 GDPR). U tajného hlasování export obsahuje jen účast
 * (kdy a u kterého bodu), protože obsah tajného hlasu s člověkem v DB svázaný není.
 */
export async function buildPersonalDataExport(ctx: AuthContext) {
  const supabase = getServerSupabase();
  const uid = ctx.user.id;
  const email = (ctx.profile.email ?? ctx.user.email ?? '').toLowerCase();

  const [profile, consents, registrations, participation, namedBallots, proposals, auditActions, boardItems, boardSupport, comments, contactMessages] = await Promise.all([
    rows(supabase.from('profiles').select('*').eq('id', uid).limit(1)),
    rows(supabase.from('user_consents').select('document_type, document_version, accepted_at, revoked_at, metadata').eq('user_id', uid).limit(MAX_ROWS)),
    loadRegistrations(uid, email),
    rows(supabase.from('voting_participation').select('voted_at, question:voting_questions(title_cs, title_en, is_secret)').eq('user_id', uid).limit(MAX_ROWS)),
    rows(supabase.from('voting_ballots').select('selected_options, created_at, question:voting_questions(title_cs, title_en)').eq('voter_user_id', uid).limit(MAX_ROWS)),
    rows(supabase.from('voting_member_proposals').select('title_cs, title_en, description_cs, description_en, status, created_at, reviewed_at').eq('proposed_by', uid).limit(MAX_ROWS)),
    rows(supabase.from('admin_audit_logs').select('action, target_type, target_id, created_at').eq('actor_id', uid).order('created_at', { ascending: false }).limit(1000)),
    rows(supabase.from('board_items').select('kind, title, body, contact, rating, status, created_at').eq('author_id', uid).limit(MAX_ROWS)),
    rows(supabase.from('board_support').select('item_id, created_at').eq('user_id', uid).limit(MAX_ROWS)),
    rows(supabase.from('content_comments').select('target, body, created_at').eq('user_id', uid).limit(MAX_ROWS)),
    email ? rows(supabase.from('contact_messages').select('topic, name, email, message, lang, status, created_at').ilike('email', email.replace(/[%_\\]/g, '')).limit(MAX_ROWS)) : Promise.resolve([]),
  ]);

  // Tajný token členské kartičky do exportu nepatří (není to údaj o osobě, ale přístupový klíč).
  const profileRow = profile[0] ? { ...profile[0] } : null;
  if (profileRow) delete profileRow.member_card_token;

  return {
    generated_at: new Date().toISOString(),
    format_version: 1,
    account: {
      id: uid,
      email: ctx.user.email ?? null,
      created_at: ctx.user.created_at ?? null,
      last_sign_in_at: ctx.user.last_sign_in_at ?? null,
      providers: (ctx.user.app_metadata?.providers as string[] | undefined) ?? [],
    },
    profile: profileRow,
    consents,
    event_registrations: registrations,
    voting: { participation, named_votes: namedBallots, proposals },
    contact_messages: contactMessages,
    admin_actions: auditActions,
    board: { items: boardItems, support: boardSupport, comments },
  };
}

/** Role, které se nesmí smazat samoobslužně (nejdřív je musí jiný správce odebrat, jinak hrozí ztráta správy webu). */
export const ERASE_BLOCKED_ROLES = new Set(['admin', 'superadmin']);

/**
 * Právo být zapomenut (čl. 17 GDPR, SEC-014): anonymizace registrací (účetní údaje zůstávají), odpojení hlasů
 * a účasti od osoby, smazání kontaktních zpráv z adresy účtu, nakonec smazání účtu v Supabase Auth
 * (profil, souhlasy a návrhy se smažou kaskádou nebo zůstanou bez autora).
 */
export async function erasePersonalData(ctx: AuthContext): Promise<Record<string, unknown>> {
  return erasePersonalDataFor(ctx.user.id, ctx.profile.email ?? ctx.user.email ?? '');
}

/** Totéž podle id účtu (automatické mazání po ochranné lhůtě). */
export async function erasePersonalDataFor(uid: string, rawEmail: string): Promise<Record<string, unknown>> {
  const supabase = getServerSupabase();
  const email = rawEmail.toLowerCase();

  const { data: summary, error } = await supabase.rpc('anonymize_user_personal_data', { p_user_id: uid, p_email: email || null });
  if (error) throw new Error(error.message);

  let contactDeleted = 0;
  if (email) {
    const { data, error: contactError } = await supabase.from('contact_messages').delete().ilike('email', email.replace(/[%_\\]/g, '')).select('id');
    if (contactError) throw new Error(contactError.message);
    contactDeleted = data?.length ?? 0;
  }

  const { error: deleteError } = await supabase.auth.admin.deleteUser(uid);
  if (deleteError) throw new Error(deleteError.message);

  return { ...((summary as Record<string, unknown>) ?? {}), contact_messages_deleted: contactDeleted };
}
