// Generováno skriptem Ostatní/scripts/db/gen-types.js; neupravuj ručně.
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export type AdminAuditLogsRow = {
  id: string;
  actor_type: string;
  actor_id: string | null;
  actor_email: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  old_value: Json | null;
  new_value: Json | null;
  details: Json;
  created_at: string;
};

export type AdminCommentsRow = {
  id: string;
  entity_type: string;
  entity_id: string;
  author_id: string | null;
  body: string;
  created_at: string;
};

export type AdminPreferencesRow = {
  user_id: string;
  key: string;
  value: Json;
  updated_at: string;
};

export type AdminPresenceRow = {
  page: string;
  user_id: string;
  seen_at: string;
};

export type AdminRoleAssignmentsRow = {
  role_id: string;
  user_id: string;
};

export type AdminRolesRow = {
  id: string;
  name: string;
  permissions: Json;
  created_at: string;
};

export type AiEmbeddingsRow = {
  key: string;
  title: string;
  body: string;
  url: string;
  audience: string;
  hash: string;
  model: string;
  embedding: unknown;
};

export type AiJobsRow = {
  id: string;
  feature: string;
  model: string;
  user_id: string | null;
  input_hash: string;
  input: string;
  output: string;
  sources: Json;
  status: string;
  tokens_in: number;
  tokens_out: number;
  ms: number;
  created_at: string;
};

export type AiKnowledgeRow = {
  id: string;
  title: string;
  body: string;
  url: string;
  audience: string;
  updated_at: string;
};

export type ApiKeysRow = {
  id: string;
  name: string;
  prefix: string;
  hash: string;
  scopes: string[];
  created_by: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

export type AppErrorsRow = {
  signature: string;
  message: string;
  path: string;
  hits: number;
  first_seen: string;
  last_seen: string;
  alerted_at: string | null;
};

export type ArticleFeedbackRow = {
  article_id: string;
  voter_key: string;
  helpful: boolean;
  created_at: string;
};

export type ArticlesRow = {
  id: string;
  slug: string;
  title_cs: string;
  title_en: string;
  excerpt_cs: string;
  excerpt_en: string;
  content_cs: string;
  content_en: string;
  category: string;
  tags: string[];
  cover_image_url: string | null;
  status: string;
  is_featured: boolean;
  published_at: string | null;
  author_id: string | null;
  approved_by: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AutomationQueueRow = {
  id: number;
  trigger: string;
  ref_id: string;
  created_at: string;
};

export type AutomationRunsRow = {
  key: string;
  period: string;
  created_at: string;
};

export type BoardItemsRow = {
  id: string;
  kind: string;
  title: string;
  body: string;
  contact: string;
  url: string;
  rating: number | null;
  author_id: string | null;
  status: string;
  expires_at: string | null;
  created_at: string;
};

export type BoardSupportRow = {
  item_id: string;
  user_id: string;
  created_at: string;
};

export type BugReportsRow = {
  id: string;
  user_id: string | null;
  url: string;
  role: string;
  agent: string;
  body: string;
  screenshot: string | null;
  resolved: boolean;
  created_at: string;
};

export type CalendarEntriesRow = {
  id: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  category: string;
  scope: string;
  audience: string;
  team: string | null;
  location: string;
  room_key: string | null;
  all_day: boolean;
  starts_at: string | null;
  ends_at: string | null;
  start_date: string | null;
  end_date: string | null;
  is_tentative: boolean;
  is_background: boolean;
  tags: string[];
  url: string | null;
  import_id: string | null;
  has_source_file: boolean;
  source_page: number | null;
  source_text: string;
  external_uid: string | null;
  dedupe_key: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CalendarImportsRow = {
  id: string;
  kind: string;
  source_label: string;
  file_name: string | null;
  file_sha256: string | null;
  file_path: string | null;
  entries_count: number;
  created_by: string | null;
  created_by_email: string | null;
  created_at: string;
  rolled_back_at: string | null;
  superseded_by: string | null;
};

export type CalendarSubscriptionsRow = {
  user_id: string;
  categories: string[];
  updated_at: string;
};

export type ChatKeysRow = {
  user_id: string;
  public_key: string;
  updated_at: string;
};

export type ChatMembersRow = {
  room_id: string;
  user_id: string;
  wrapped_key: string;
  wrap_iv: string;
  wrapper_key: string;
  for_key: string;
};

export type ChatMessagesRow = {
  id: number;
  room_id: string;
  sender_id: string | null;
  iv: string;
  cipher: string;
  created_at: string;
};

export type ChatRoomsRow = {
  id: string;
  name_iv: string;
  name_cipher: string;
  created_by: string | null;
  created_at: string;
};

export type CommunityPagesRow = {
  id: string;
  kind: string;
  title: string;
  body: string;
  position: number;
};

export type ContactMessagesRow = {
  id: string;
  topic: string;
  name: string;
  email: string;
  message: string;
  lang: string;
  status: string;
  handled_by: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string;
  assignee: string | null;
  internal_note: string;
  sla_notified_at: string | null;
};

export type ContentCommentsRow = {
  id: string;
  target: string;
  target_id: string;
  user_id: string;
  body: string;
  hidden: boolean;
  created_at: string;
};

export type CronRunsRow = {
  job: string;
  last_run_at: string;
  ok: boolean;
  result: Json;
};

export type CzuVerificationsRow = {
  user_id: string;
  email: string;
  code_hash: string;
  expires_at: string;
  attempts: number;
};

export type DocAccessLogRow = {
  id: string;
  file_id: string | null;
  issued_id: string | null;
  user_id: string | null;
  via: string;
  created_at: string;
};

export type DocApprovalsRow = {
  file_id: string;
  version: number;
  user_id: string;
  status: string;
  decided_at: string | null;
};

export type DocCommentsRow = {
  id: string;
  file_id: string;
  author_id: string | null;
  body: string;
  created_at: string;
};

export type DocCountersRow = {
  year: number;
  last: number;
};

export type DocFilesRow = {
  id: string;
  title: string;
  folder: string;
  tags: string[];
  visibility: string;
  version: number;
  valid_until: string | null;
  responsible_id: string | null;
  event_id: string | null;
  checklist: Json;
  reminded_on: string | null;
  search_text: string;
  created_at: string;
};

export type DocIssuedRow = {
  id: string;
  number: string;
  code: string;
  template_key: string | null;
  lang: string;
  title: string;
  recipient_name: string;
  user_id: string | null;
  event_id: string | null;
  path: string | null;
  stamped: boolean;
  created_by: string | null;
  created_at: string;
  revoked_at: string | null;
  revoke_reason: string;
  backed_up_at: string | null;
};

export type DocMailRow = {
  id: string;
  received_on: string;
  sender: string;
  subject: string;
  status: string;
  note: string;
  file_id: string | null;
};

export type DocMinutesRow = {
  id: string;
  title: string;
  meeting_date: string;
  attendees: string;
  items: Json;
  tasks_at: string | null;
  created_at: string;
};

export type DocSharesRow = {
  id: string;
  file_id: string;
  token_hash: string;
  note: string;
  expires_at: string;
  created_at: string;
};

export type DocTemplatesRow = {
  key: string;
  name_cs: string;
  name_en: string;
  title_cs: string;
  title_en: string;
  body_cs: string;
  body_en: string;
  letterhead: boolean;
  verifiable: boolean;
  checklist: string[];
  updated_at: string;
};

export type DocVersionsRow = {
  file_id: string;
  version: number;
  path: string;
  filename: string;
  size: number;
  note: string;
  created_by: string | null;
  created_at: string;
};

export type DrawsRow = {
  id: string;
  title: string;
  source: string;
  entrants: number;
  winners: string[];
  drawn_by: string | null;
  drawn_at: string;
};

export type EmailLogRow = {
  id: number;
  recipient: string;
  subject: string;
  ok: boolean;
  error: string;
  created_at: string;
};

export type EmailTemplatesRow = {
  id: string;
  key: string;
  lang: string;
  subject: string;
  body: string;
};

export type EventBlockSignupsRow = {
  block_id: string;
  registration_id: string;
  created_at: string;
};

export type EventBlocksRow = {
  id: string;
  event_id: string;
  starts_at: string;
  ends_at: string;
  title_cs: string;
  title_en: string;
  location: string;
  signup: boolean;
  capacity: number | null;
};

export type EventChecklistItemsRow = {
  id: string;
  event_id: string;
  phase: string;
  title: string;
  assignee: string;
  is_done: boolean;
  position: number;
  created_at: string;
  updated_at: string;
};

export type EventCodesRow = {
  id: string;
  event_id: string;
  code: string;
  kind: string;
  value: number;
  max_uses: number | null;
  expires_at: string | null;
  note: string;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
};

export type EventExtrasRow = {
  event_id: string;
  recap_cs: string;
  recap_en: string;
  attendees: number | null;
  questions_enabled: boolean;
  guest_name: string;
  certificate_enabled: boolean;
  transfer_enabled: boolean;
  updated_at: string;
};

export type EventFeedbackRow = {
  id: string;
  event_id: string;
  registration_id: string;
  rating: number;
  would_recommend: boolean | null;
  comment: string;
  created_at: string;
};

export type EventOrganizerShiftsRow = {
  id: string;
  event_id: string;
  role: string;
  person_name: string;
  starts_at: string | null;
  ends_at: string | null;
  note: string;
  created_at: string;
  updated_at: string;
  user_id: string | null;
};

export type EventQuestionsRow = {
  id: string;
  event_id: string;
  question: string;
  author_name: string;
  created_at: string;
};

export type EventRegistrationsRow = {
  id: string;
  event_id: string;
  user_id: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  custom_answers: Json;
  status: string;
  payment_status: string;
  amount_czk: number;
  variable_symbol: string | null;
  ticket_token: string;
  lang: string;
  promoted_at: string | null;
  notify_promotion: boolean;
  paid_at: string | null;
  cancelled_at: string | null;
  checked_in_at: string | null;
  checked_in_by: string | null;
  gdpr_consent_at: string;
  anonymized_at: string | null;
  created_at: string;
  updated_at: string;
  reminder_24h_sent_at: string | null;
  reminder_2h_sent_at: string | null;
  seats: number;
  guest_names: string | null;
  photo_consent: boolean | null;
  code_id: string | null;
  discount_czk: number;
  confirm_by: string | null;
  confirmed_at: string | null;
  refund_due_czk: number | null;
  feedback_sent_at: string | null;
  team_name: string | null;
  shop_order_id: string | null;
};

export type EventsRow = {
  id: string;
  slug: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  event_type: string;
  location_name: string;
  location_address: string;
  location_instructions_cs: string;
  location_instructions_en: string;
  map_links: Json;
  starts_at: string;
  ends_at: string | null;
  capacity: number | null;
  cover_image_url: string | null;
  status: string;
  visibility: string;
  private_token: string | null;
  is_featured: boolean;
  co_organizers: Json;
  series_id: string | null;
  lessons_learned: string;
  deleted_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  registration_enabled: boolean;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
  price_czk: number;
  price_member_czk: number | null;
  payment_iban: string | null;
  payment_vs_prefix: string | null;
  waitlist_enabled: boolean;
  custom_fields: Json;
  registration_retention_days: number;
  reminders_enabled: boolean;
  payment_due_days: number | null;
  registration_rules: Json;
  online_url: string | null;
  outdoor: boolean;
  feedback_enabled: boolean;
};

export type FaqItemsRow = {
  id: string;
  category: string;
  question_cs: string;
  question_en: string;
  answer_cs: string;
  answer_en: string;
  position: number;
  is_published: boolean;
  created_at: string;
  updated_at: string;
};

export type FinAccountsRow = {
  id: string;
  name: string;
  kind: string;
  account_number: string;
  iban: string;
  opening_balance: number;
  active: boolean;
};

export type FinBudgetsRow = {
  id: string;
  year: number;
  event_id: string | null;
  category: string;
  planned: number;
};

export type FinCollectionsRow = {
  id: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  target: number;
  is_public: boolean;
};

export type FinCountersRow = {
  key: string;
  value: number;
};

export type FinCreditsRow = {
  id: string;
  user_id: string;
  amount: number;
  reason: string;
  transaction_id: string | null;
  registration_id: string | null;
  created_at: string;
};

export type FinEventCashRow = {
  event_id: string;
  before_amount: number;
  revenue: number;
  deposited: number;
  ticket_price: number;
  unit_cost: number;
  note: string;
};

export type FinGrantsRow = {
  id: string;
  name: string;
  provider: string;
  amount: number;
  valid_from: string | null;
  valid_to: string | null;
};

export type FinInvoicesRow = {
  id: string;
  direction: string;
  number: string;
  partner_id: string | null;
  party_name: string;
  party_email: string;
  party_ico: string;
  party_account: string;
  description: string;
  amount: number;
  issued_on: string;
  due_on: string;
  vs: string;
  status: string;
  event_id: string | null;
  reminded_at: string | null;
  attachments: string[];
  created_at: string;
};

export type FinLockedMonthsRow = {
  month: string;
  locked_by: string | null;
  locked_at: string;
};

export type FinRecurringRow = {
  id: string;
  name: string;
  amount: number;
  period: string;
  category: string;
  next_due: string;
  reminded_on: string | null;
};

export type FinReimbursementsRow = {
  id: string;
  user_id: string | null;
  claimant_name: string;
  kind: string;
  amount: number;
  spent_on: string;
  category: string;
  event_id: string | null;
  account_number: string;
  note: string;
  km: number | null;
  receipts: string[];
  status: string;
  treasurer_by: string | null;
  chair_by: string | null;
  settled_amount: number | null;
  transaction_id: string | null;
  created_at: string;
};

export type FinTransactionsRow = {
  id: string;
  account_id: string | null;
  booked_on: string;
  amount: number;
  activity: string;
  category: string;
  description: string;
  counterparty: string;
  counterparty_account: string;
  vs: string;
  project: string;
  event_id: string | null;
  grant_id: string | null;
  eligible: boolean;
  collection_id: string | null;
  donation: string | null;
  doc_number: string;
  source: string;
  external_id: string | null;
  match_type: string | null;
  match_id: string | null;
  match_diff: number;
  storno_of: string | null;
  attachments: string[];
  created_by: string | null;
  created_at: string;
};

export type GalleryAlbumsRow = {
  id: string;
  slug: string;
  title_cs: string;
  title_en: string;
  taken_on: string;
  published: boolean;
  event_id: string | null;
};

export type GalleryPhotosRow = {
  id: string;
  album_id: string;
  path: string;
  thumb: string;
  created_at: string;
  approved: boolean;
  registration_id: string | null;
  blurry: boolean;
  backed_up_at: string | null;
  alt: string;
  tags: string[];
};

export type GrantApplicationsRow = {
  id: string;
  title: string;
  provider: string;
  deadline: string | null;
  amount: number;
  status: string;
  note: string;
};

export type HandoverItemsRow = {
  id: string;
  role: string;
  title: string;
  done: boolean;
  position: number;
};

export type IdeasRow = {
  id: string;
  title: string;
  body: string;
  author: string;
  status: string;
  task_id: string | null;
  created_at: string;
};

export type InvItemsRow = {
  id: string;
  name: string;
  category: string;
  description: string;
  room: string;
  location: string;
  owner: string;
  external_lender: string;
  external_return_by: string | null;
  quantity: number;
  min_quantity: number;
  bundle: string;
  accessories: string[];
  serial_number: string;
  warranty_until: string | null;
  next_inspection: string | null;
  invoice_url: string;
  manual_url: string;
  requires_training: boolean;
  is_public: boolean;
  price_member_czk: number;
  price_external_czk: number;
  deposit_czk: number;
  status: string;
  holder_id: string | null;
  last_audit_at: string | null;
  qr_token: string;
  created_at: string;
};

export type InvLoanItemsRow = {
  loan_id: string;
  item_id: string;
  qty: number;
  photo_out: string | null;
  photo_in: string | null;
  condition_note: string;
};

export type InvLoansRow = {
  id: string;
  user_id: string | null;
  borrower_name: string;
  borrower_email: string | null;
  event_id: string | null;
  starts_at: string;
  ends_at: string;
  status: string;
  note: string;
  fee_czk: number;
  deposit_czk: number;
  deposit_state: string;
  vs: string;
  confirmed_at: string | null;
  issued_at: string | null;
  returned_at: string | null;
  pickup_reminder_at: string | null;
  return_reminder_at: string | null;
  overdue_reminder_at: string | null;
  created_at: string;
};

export type InvLogRow = {
  id: string;
  item_id: string | null;
  kind: string;
  text: string;
  cost_czk: number;
  photo_path: string | null;
  actor_id: string | null;
  resolved_at: string | null;
  created_at: string;
};

export type InvWishlistRow = {
  id: string;
  name: string;
  note: string;
  price_czk: number;
  done: boolean;
  created_at: string;
};

export type IpAccessRequestsRow = {
  id: string;
  ip_address: string;
  requester_name: string;
  requester_contact: string;
  reason: string | null;
  status: string;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
};

export type LoyaltyRedemptionsRow = {
  id: string;
  user_id: string;
  hours: number;
  code: string;
  created_at: string;
};

export type MailInboxRow = {
  id: string;
  message_id: string;
  from_email: string;
  from_name: string;
  subject: string;
  body: string;
  received_at: string;
  status: string;
  assignee: string | null;
  replies: Json;
};

export type MailOutboxRow = {
  id: string;
  payload: Json;
  attempts: number;
  next_at: string;
  last_error: string;
  created_at: string;
};

export type MeetingVotesRow = {
  meeting_id: string;
  point: number;
  user_id: string;
  vote: string;
};

export type MeetingsRow = {
  id: string;
  title: string;
  starts_on: string;
  place: string;
  points: string;
  minutes: string;
  attendees: string[];
};

export type MemberAdminNotesRow = {
  profile_id: string;
  note: string;
  updated_by: string | null;
  updated_at: string;
};

export type MemberApplicationsRow = {
  id: string;
  full_name: string;
  email: string;
  study_program: string;
  faculty: string;
  motivation: string;
  referrer_id: string | null;
  status: string;
  lang: string;
  admin_note: string;
  linked_at: string | null;
  decided_at: string | null;
  created_at: string;
};

export type MemberAvailabilityRow = {
  id: string;
  user_id: string;
  kind: string;
  start_date: string;
  end_date: string;
  created_at: string;
};

export type MemberCertsRow = {
  id: string;
  user_id: string;
  kind: string;
  label: string;
  valid_until: string | null;
  verified: boolean;
};

export type MemberDocumentsRow = {
  id: string;
  title_cs: string;
  title_en: string;
  category: string;
  file_url: string;
  meeting_date: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type MemberFeesRow = {
  id: string;
  user_id: string;
  period: string;
  amount: number;
  status: string;
  due_on: string | null;
  paid_on: string | null;
  reminded: string[];
};

export type MemberHoursRow = {
  id: string;
  user_id: string;
  event_id: string | null;
  worked_on: string;
  hours: number;
  note: string;
  approved: boolean;
};

export type MemberKudosRow = {
  id: string;
  from_user: string;
  to_user: string;
  message: string;
  created_at: string;
};

export type MemberNoticesRow = {
  id: string;
  title: string;
  body: string;
  team: string | null;
  created_at: string;
  emailed_at: string | null;
};

export type MemberPositionHistoryRow = {
  id: string;
  profile_id: string;
  position: string;
  start_date: string;
  end_date: string | null;
  created_by: string | null;
  created_at: string;
};

export type MemberPrefsRow = {
  user_id: string;
  referral_code: string;
  leaderboard: boolean;
  alumni_listed: boolean;
  buddy_id: string | null;
  onboarding: string[];
};

export type MemberRequestsRow = {
  id: string;
  user_id: string;
  kind: string;
  title: string;
  body: string;
  status: string;
  reply: string;
  created_at: string;
};

export type ModuleOwnersRow = {
  module_key: string;
  user_id: string;
};

export type ModuleSettingsRow = {
  module_key: string;
  visibility: string;
  config: Json;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type NavLinksRow = {
  id: string;
  label_cs: string;
  label_en: string;
  href: string;
  position: number;
  active: boolean;
};

export type NlCampaignsRow = {
  id: string;
  slug: string;
  kind: string;
  subject: string;
  subject_b: string;
  ab_percent: number;
  ab_until: string | null;
  blocks: Json;
  segments: string[];
  recipients: string[];
  links: string[];
  status: string;
  scheduled_at: string | null;
  sent_at: string | null;
  public_archive: boolean;
  created_at: string;
};

export type NlSendsRow = {
  id: string;
  campaign_id: string;
  subscriber_id: string | null;
  email: string;
  variant: string;
  token: string;
  status: string;
  error: string;
  sent_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  unsubscribed_at: string | null;
};

export type NlSubscribersRow = {
  id: string;
  email: string;
  name: string;
  segments: string[];
  status: string;
  token: string;
  source: string;
  lang: string;
  confirmed_at: string | null;
  last_open_at: string | null;
  welcome_step: number;
  welcome_next_at: string | null;
  created_at: string;
};

export type NoticeReadsRow = {
  notice_id: string;
  user_id: string;
  read_at: string;
};

export type NotificationPrefsRow = {
  user_id: string;
  email: boolean;
  quiet_from: number;
  quiet_to: number;
};

export type NotificationsRow = {
  id: string;
  user_id: string;
  title: string;
  url: string;
  read_at: string | null;
  created_at: string;
};

export type PartnerContactsRow = {
  id: string;
  org_id: string;
  name: string;
  role: string;
  email: string | null;
  phone: string | null;
  note: string;
  created_at: string;
};

export type PartnerContractsRow = {
  id: string;
  org_id: string;
  title: string;
  value_czk: number | null;
  starts_on: string | null;
  ends_on: string | null;
  renewal_notice_days: number;
  file_path: string | null;
  notes: string;
  reminded_on: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type PartnerInteractionsRow = {
  id: string;
  org_id: string;
  kind: string;
  happened_on: string;
  summary: string;
  created_by: string | null;
  created_at: string;
};

export type PartnerOrgsRow = {
  id: string;
  name: string;
  ico: string | null;
  dic: string | null;
  address: string;
  website: string | null;
  kind: string;
  stage: string;
  notes: string;
  owner_id: string | null;
  next_followup_on: string | null;
  followup_note: string;
  followup_reminded_on: string | null;
  is_public: boolean;
  public_tier: string;
  logo_url: string | null;
  public_url: string | null;
  public_text_cs: string;
  public_text_en: string;
  public_position: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type PartnerPageRow = {
  id: boolean;
  intro_cs: string;
  intro_en: string;
  offer_cs: string;
  offer_en: string;
  media_kit_url: string | null;
  contact_email: string | null;
  updated_by: string | null;
  updated_at: string;
};

export type PasskeyChallengesRow = {
  id: string;
  user_id: string | null;
  challenge: string;
  expires_at: string;
};

export type PasskeysRow = {
  id: string;
  user_id: string;
  credential_id: string;
  public_key: string;
  counter: number;
  transports: string[];
  name: string;
  created_at: string;
  last_used_at: string | null;
};

export type PaymentsRow = {
  id: string;
  session_id: string;
  kind: string;
  ref_id: string;
  amount_czk: number;
  fee_czk: number | null;
  status: string;
  created_at: string;
  paid_at: string | null;
};

export type PermissionDelegationsRow = {
  id: string;
  from_user: string;
  to_user: string;
  permissions: Json;
  starts_at: string;
  ends_at: string;
  note: string;
  revoked_at: string | null;
  created_at: string;
};

export type PhoneContactsRow = {
  id: string;
  name: string;
  department: string;
  room: string;
  extension: string;
  phone: string;
  email: string;
};

export type PollOptionsRow = {
  id: string;
  poll_id: string;
  label_cs: string;
  label_en: string;
  image_url: string | null;
  starts_at: string | null;
  ends_at: string | null;
  position: number;
};

export type PollVotersRow = {
  poll_id: string;
  voter_key: string;
  created_at: string;
};

export type PollVotesRow = {
  id: string;
  poll_id: string;
  option_id: string;
  created_at: string;
};

export type PollsRow = {
  id: string;
  slug: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  kind: string;
  audience: string;
  vote_mode: string;
  multiple: boolean;
  max_choices: number;
  results_visibility: string;
  status: string;
  opens_at: string | null;
  closes_at: string | null;
  calendar_entry_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type PrContactsRow = {
  id: string;
  kind: string;
  name: string;
  org: string;
  email: string;
  phone: string;
  note: string;
};

export type PrDaysRow = {
  id: string;
  month: number;
  day: number;
  title: string;
};

export type PrMediaRow = {
  id: string;
  url: string;
  title: string;
  tags: string[];
  consent: string;
  note: string;
};

export type PrPlacesRow = {
  id: string;
  place: string;
  what: string;
  hung_on: string | null;
  remove_on: string | null;
  removed: boolean;
};

export type PrPostsRow = {
  id: string;
  title: string;
  campaign: string;
  channels: string[];
  stage: string;
  publish_at: string | null;
  brief: string;
  copy: string;
  hashtags: string;
  image: string;
  url: string;
  designer_id: string | null;
  writer_id: string | null;
  event_id: string | null;
  approved_by: string | null;
  reach: number;
  clicks: number;
  show_on_home: boolean;
  created_at: string;
  canva_url: string;
};

export type PrPressRow = {
  id: string;
  kind: string;
  title: string;
  url: string;
  body: string;
  published_on: string | null;
  is_public: boolean;
};

export type PrSnippetsRow = {
  id: string;
  kind: string;
  title: string;
  body: string;
};

export type PrTeamMembersRow = {
  team: string;
  user_id: string;
};

export type ProcessingPurposeVersionsRow = {
  key: string;
  version: number;
  snapshot: Json;
  changed_by: string | null;
  changed_at: string;
};

export type ProcessingPurposesRow = {
  key: string;
  name_cs: string;
  name_en: string;
  legal_basis: string;
  data_categories: string;
  recipients: string;
  retention: string;
  consent_type: string | null;
  is_public: boolean;
  version: number;
  updated_at: string;
};

export type ProfilesRow = {
  id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  locale: string;
  is_member: boolean;
  module_permissions: Json;
  created_at: string;
  updated_at: string;
  role: string;
  is_active: boolean;
  username: string | null;
  member_since: string | null;
  member_position: string | null;
  study_program: string | null;
  study_year: number | null;
  phone: string | null;
  directory_visible: boolean;
  directory_share_email: boolean;
  directory_share_phone: boolean;
  member_card_token: string | null;
  faculty: string | null;
  dietary: string | null;
  tshirt_size: string | null;
  skills: string[];
  membership_status: string | null;
  paused_until: string | null;
  membership_end_requested_at: string | null;
  membership_end_reason: string | null;
  bio: string | null;
  avatar_path: string | null;
  birth_date: string | null;
  birthday_greetings: boolean;
  czu_email: string | null;
  czu_verified_at: string | null;
};

export type PublicDocumentsRow = {
  id: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  category: string;
  file_url: string;
  year: number | null;
  position: number;
  is_published: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type PushMessagesRow = {
  id: string;
  title: string;
  body: string;
  url: string;
  created_at: string;
};

export type PushSubscriptionsRow = {
  endpoint: string;
  user_id: string;
  created_at: string;
};

export type QaQuestionsRow = {
  id: string;
  room_id: string;
  body: string;
  status: string;
  created_at: string;
};

export type QaRoomsRow = {
  id: string;
  code: string;
  title: string;
  open: boolean;
  created_at: string;
  kind: string;
  event_id: string | null;
};

export type QaVotesRow = {
  question_id: string;
  device: string;
};

export type QuizAnswersRow = {
  player_id: string;
  question: number;
  choice: number;
};

export type QuizGamesRow = {
  id: string;
  code: string;
  title: string;
  questions: Json;
  current: number;
  revealed: boolean;
  created_at: string;
};

export type QuizPlayersRow = {
  id: string;
  game_id: string;
  name: string;
  token_hash: string;
};

export type RedirectsRow = {
  id: string;
  slug: string;
  target: string;
  active: boolean;
  hits: number;
};

export type RoadmapItemsRow = {
  id: string;
  title_cs: string;
  title_en: string;
  note_cs: string;
  note_en: string;
  phase: string;
  status: string;
  done_on: string | null;
  is_public: boolean;
  created_at: string;
};

export type RoadmapVotesRow = {
  item_id: string;
  user_id: string;
};

export type SecurityEventsRow = {
  id: string;
  kind: string;
  subject_hash: string | null;
  ip_hash: string | null;
  created_at: string;
};

export type ShopCodesRow = {
  code: string;
  kind: string;
  value: number;
  balance: number;
  max_uses: number | null;
  uses: number;
  valid_from: string | null;
  valid_until: string | null;
  recipient: string;
  message: string;
  order_id: string | null;
  active: boolean;
  created_at: string;
};

export type ShopDesignVotesRow = {
  design_id: string;
  user_id: string;
};

export type ShopDesignsRow = {
  id: string;
  title: string;
  image: string;
  active: boolean;
};

export type ShopOrderItemsRow = {
  id: string;
  order_id: string;
  product_id: string | null;
  name: string;
  qty: number;
  unit_price: number;
  preorder_wave: string;
  components: Json;
  recipient: string;
  message: string;
  returned: number;
};

export type ShopOrdersRow = {
  id: string;
  number: number;
  token: string;
  user_id: string | null;
  email: string;
  name: string;
  status: string;
  payment: string;
  channel: string;
  subtotal: number;
  discount: number;
  voucher_used: number;
  tip: number;
  total: number;
  coupon_code: string | null;
  voucher_code: string | null;
  vs: string;
  note: string;
  internal_note: string;
  pickup_slot: string;
  log: Json;
  paid_at: string | null;
  issued_at: string | null;
  booked_at: string | null;
  created_at: string;
  shipping_czk: number;
  packeta_point_id: string | null;
  packeta_point_name: string | null;
  packet_id: string | null;
  tickets_czk: number;
};

export type ShopProductsRow = {
  id: string;
  slug: string;
  category: string;
  name_cs: string;
  name_en: string;
  description_cs: string;
  description_en: string;
  size_guide_cs: string;
  size_guide_en: string;
  price_czk: number;
  member_price_czk: number | null;
  images: string[];
  labels: string[];
  members_only: boolean;
  preorder_wave: string;
  preorder_until: string | null;
  limited_until: string | null;
  related: string[];
  bundle_items: Json;
  digital_path: string | null;
  active: boolean;
  created_at: string;
};

export type ShopVariantsRow = {
  id: string;
  product_id: string;
  label: string;
  stock: number;
  min_stock: number;
  inv_item_id: string | null;
  active: boolean;
  sort: number;
};

export type ShopWatchRow = {
  variant_id: string;
  email: string;
  created_at: string;
};

export type ShowcaseEntriesRow = {
  id: string;
  kind: string;
  slug: string;
  title_cs: string;
  title_en: string;
  body_cs: string;
  body_en: string;
  meta: string;
  position: number;
  published: boolean;
};

export type SiteSettingsRow = {
  key: string;
  value: Json;
  is_public: boolean;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type TaskAssigneesRow = {
  task_id: string;
  user_id: string;
};

export type TaskNotesRow = {
  id: string;
  title: string;
  body: string;
  is_pinned: boolean;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type TasksRow = {
  id: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  due_date: string | null;
  team: string | null;
  position: number;
  event_id: string | null;
  reminder_sent_on: string | null;
  completed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type TeamGoalsRow = {
  id: string;
  team: string;
  title: string;
  due_on: string | null;
  done: boolean;
};

export type TrustboxHandlersRow = {
  user_id: string;
  added_by: string | null;
  created_at: string;
};

export type TrustboxMessagesRow = {
  id: string;
  report_id: string;
  author: string;
  kind: string;
  body_enc: string;
  attachments: Json;
  created_at: string;
};

export type TrustboxReportsRow = {
  id: string;
  code_hash: string;
  status: string;
  category: string;
  label: string;
  created_at: string;
  verified_at: string | null;
  last_reporter_at: string | null;
  last_staff_at: string | null;
  reminded_at: string | null;
  resolved_at: string | null;
};

export type UiTextsRow = {
  id: string;
  lang: string;
  key: string;
  value: string;
};

export type UserConsentsRow = {
  id: string;
  user_id: string;
  document_type: string;
  document_version: string;
  accepted_at: string;
  revoked_at: string | null;
  metadata: Json;
};

export type VotingBallotsRow = {
  id: string;
  question_id: string;
  selected_options: Json;
  voter_user_id: string | null;
  created_at: string;
  receipt_hash: string | null;
};

export type VotingCommentsRow = {
  id: string;
  question_id: string;
  user_id: string;
  body: string;
  created_at: string;
};

export type VotingGroupMembersRow = {
  group_key: string;
  user_id: string;
  added_at: string;
};

export type VotingMemberProposalsRow = {
  id: string;
  session_id: string;
  proposed_by: string | null;
  title_cs: string;
  title_en: string | null;
  description_cs: string | null;
  description_en: string | null;
  question_type: string;
  options: Json;
  max_choices: number;
  is_secret: boolean;
  status: string;
  rejection_reason: string | null;
  approved_question_id: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
};

export type VotingParticipationRow = {
  id: string;
  question_id: string;
  user_id: string | null;
  voted_at: string;
};

export type VotingProxiesRow = {
  session_id: string;
  from_user: string;
  to_user: string;
  created_at: string;
};

export type VotingQuestionsRow = {
  id: string;
  session_id: string;
  sort_order: number;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  question_type: string;
  options: Json;
  max_choices: number;
  is_secret: boolean;
  status: string;
  opened_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
  round_number: number;
  parent_question_id: string | null;
  proposed_by: string | null;
  annulled_reason: string | null;
  annulled_at: string | null;
  annulled_by: string | null;
  opens_at: string | null;
  closes_at: string | null;
  allow_vote_change: boolean;
  reminder_sent_at: string | null;
  tiebreak_option: string | null;
  tiebreak_by: string | null;
  tiebreak_at: string | null;
  attachments: Json;
  audience_group: string | null;
  eligible_snapshot: number | null;
  discussion_enabled: boolean;
  follow_up_task_id: string | null;
  follow_up_entry_id: string | null;
};

export type VotingSessionsRow = {
  id: string;
  title_cs: string;
  title_en: string;
  description_cs: string;
  description_en: string;
  starts_at: string | null;
  status: string;
  quorum_required: number;
  projection_token: string;
  closed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  pause_reason: string | null;
  allow_member_proposals: boolean;
  remind_non_voters: boolean;
  allow_proxies: boolean;
};

export type WebFeedbackRow = {
  id: string;
  rating: number;
  body: string;
  path: string;
  created_at: string;
};

export type WebStatsRow = {
  day: string;
  kind: string;
  path: string;
  source: string;
  campaign: string;
  hits: number;
  total: number;
};

export type WebhookDeliveriesRow = {
  id: string;
  webhook_id: string;
  event: string;
  payload: Json;
  attempts: number;
  next_at: string;
  done_at: string | null;
  error: string;
  created_at: string;
};

export type WebhooksRow = {
  id: string;
  kind: string;
  target: string;
  secret: string;
  events: string[];
  active: boolean;
  created_at: string;
};
