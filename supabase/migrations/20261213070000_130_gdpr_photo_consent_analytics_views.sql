-- 130: CUST-002 / EVT-041 – volitelný souhlas s focením u registrace na akci
--      + sloupec `views` pro analytiku adminu (dříve chyběl a /api/admin/analytics padal na fallbacku).
-- Idempotentní: lze spustit opakovaně.

alter table public.rsvp add column if not exists photo_consent boolean not null default false;
alter table public.rsvp add column if not exists photo_consent_at timestamptz;
comment on column public.rsvp.photo_consent is 'EVT-041: účastník udělil volitelný souhlas s focením pro propagaci spolku.';

alter table public.events add column if not exists views integer not null default 0;
alter table public.posts add column if not exists views integer not null default 0;

notify pgrst, 'reload schema';
