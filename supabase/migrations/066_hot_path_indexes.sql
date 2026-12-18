-- Indexy pro časté dotazy: fronta opakování e-mailů, zvoneček uživatele, nesplacené příspěvky, běhy cronu.
create index if not exists mail_outbox_next_idx on public.mail_outbox (next_at);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx on public.notifications (user_id) where read_at is null;
create index if not exists member_fees_status_idx on public.member_fees (status, due_on);
