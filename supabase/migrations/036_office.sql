-- 036: modul Dokumenty & certifikáty (DOC-001 až DOC-045). Výchozí skrytý (CUST-001). Idempotentní; bez BEGIN/COMMIT.
-- Bez policies: vše jde přes service role v API po guardu nebo s ověřeným kódem / tokenem.

insert into public.module_settings (module_key, visibility) values ('office', 'hidden') on conflict (module_key) do nothing;

create table if not exists public.doc_templates (
  key         text primary key check (key ~ '^[a-z0-9_]{2,40}$'),
  name_cs     text not null,
  name_en     text not null default '',
  title_cs    text not null default '',
  title_en    text not null default '',
  body_cs     text not null default '' check (length(body_cs) <= 20000),
  body_en     text not null default '' check (length(body_en) <= 20000),
  letterhead  boolean not null default true,
  verifiable  boolean not null default true,
  checklist   text[] not null default '{}',
  updated_at  timestamptz not null default now()
);

create table if not exists public.doc_counters (year integer primary key, last integer not null);

create table if not exists public.doc_issued (
  id             uuid primary key default gen_random_uuid(),
  number         text not null unique,
  code           text not null unique,
  template_key   text,
  lang           text not null default 'cs' check (lang in ('cs', 'en')),
  title          text not null,
  recipient_name text not null default '',
  user_id        uuid references auth.users (id) on delete set null,
  event_id       uuid references public.events (id) on delete set null,
  path           text,
  stamped        boolean not null default false,
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  revoked_at     timestamptz,
  revoke_reason  text not null default ''
);
create index if not exists doc_issued_user_idx on public.doc_issued (user_id, created_at desc);

create table if not exists public.doc_files (
  id             uuid primary key default gen_random_uuid(),
  title          text not null check (length(title) between 1 and 200),
  folder         text not null default '' check (length(folder) <= 120),
  tags           text[] not null default '{}',
  visibility     text not null default 'board' check (visibility in ('public', 'members', 'board')),
  version        integer not null default 0,
  valid_until    date,
  responsible_id uuid references auth.users (id) on delete set null,
  event_id       uuid references public.events (id) on delete set null,
  checklist      jsonb not null default '[]'::jsonb check (jsonb_typeof(checklist) = 'array'),
  reminded_on    date,
  search_text    text not null default '',
  created_at     timestamptz not null default now()
);

create table if not exists public.doc_versions (
  file_id    uuid not null references public.doc_files (id) on delete cascade,
  version    integer not null,
  path       text not null,
  filename   text not null,
  size       integer not null default 0,
  note       text not null default '',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (file_id, version)
);

create table if not exists public.doc_comments (
  id         uuid primary key default gen_random_uuid(),
  file_id    uuid not null references public.doc_files (id) on delete cascade,
  author_id  uuid references auth.users (id) on delete set null,
  body       text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

-- Schvalovací kolečko (DOC-010): prostý elektronický podpis přihlášeného člena výboru ke konkrétní verzi.
create table if not exists public.doc_approvals (
  file_id    uuid not null references public.doc_files (id) on delete cascade,
  version    integer not null,
  user_id    uuid not null references auth.users (id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_at timestamptz,
  primary key (file_id, version, user_id)
);

create table if not exists public.doc_shares (
  id         uuid primary key default gen_random_uuid(),
  file_id    uuid not null references public.doc_files (id) on delete cascade,
  token_hash text not null unique,
  note       text not null default '',
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.doc_access_log (
  id         uuid primary key default gen_random_uuid(),
  file_id    uuid references public.doc_files (id) on delete cascade,
  issued_id  uuid references public.doc_issued (id) on delete cascade,
  user_id    uuid references auth.users (id) on delete set null,
  via        text not null default 'admin' check (via in ('admin', 'member', 'share', 'public')),
  created_at timestamptz not null default now()
);

create table if not exists public.doc_mail (
  id          uuid primary key default gen_random_uuid(),
  received_on date not null,
  sender      text not null check (length(sender) between 1 and 200),
  subject     text not null default '',
  status      text not null default 'new' check (status in ('new', 'in_progress', 'done')),
  note        text not null default '',
  file_id     uuid references public.doc_files (id) on delete set null
);

create table if not exists public.doc_minutes (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(title) between 1 and 200),
  meeting_date date not null,
  attendees    text not null default '',
  items        jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  tasks_at     timestamptz,
  created_at   timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['doc_templates','doc_counters','doc_issued','doc_files','doc_versions','doc_comments','doc_approvals','doc_shares','doc_access_log','doc_mail','doc_minutes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit) values ('office', 'office', false, 26214400) on conflict (id) do nothing;
  end if;
end
$$;

-- Číslo oficiálního dokumentu PUP-RRRR-NNN (DOC-011); bez mezer i při souběhu.
create or replace function public.doc_next_number(p_year integer)
returns text
language sql
security definer
set search_path = public
as $$
  insert into public.doc_counters (year, last) values (p_year, 1)
  on conflict (year) do update set last = doc_counters.last + 1
  returning 'PUP-' || p_year || '-' || lpad(last::text, 3, '0');
$$;
revoke all on function public.doc_next_number(integer) from public, anon, authenticated;
grant execute on function public.doc_next_number(integer) to service_role;

-- Výchozí šablony (text lze upravit ve správě; existující se nepřepisují).
insert into public.doc_templates (key, name_cs, name_en, title_cs, title_en, body_cs, body_en, verifiable, checklist) values
('confirmation', 'Potvrzení o činnosti', 'Confirmation of activity', 'Potvrzení o činnosti ve spolku', 'Confirmation of activity',
 E'Potvrzujeme, že {{jmeno}} se v období {{obdobi}} aktivně podílel(a) na činnosti studentského spolku Pupen ve funkci {{funkce}}.\n\nZúčastnil(a) se celkem {{pocet_akci}} akcí spolku.\n\nV Praze dne {{datum}}',
 E'We confirm that {{jmeno}} took an active part in the Pupen student association during {{obdobi}} as {{funkce}}.\n\nThey attended {{pocet_akci}} association events in total.\n\nPrague, {{datum}}', true, '{}'),
('certificate', 'Certifikát účastníka', 'Certificate of participation', 'Certifikát', 'Certificate',
 E'# {{jmeno}}\n\nse zúčastnil(a) akce {{akce}} pořádané studentským spolkem Pupen.\n\nV Praze dne {{datum}}',
 E'# {{jmeno}}\n\ntook part in {{akce}}, organised by the Pupen student association.\n\nPrague, {{datum}}', true, '{}'),
('cooperation', 'Smlouva o spolupráci', 'Cooperation agreement', 'Smlouva o spolupráci', 'Cooperation agreement',
 E'Studentský spolek Pupen (dále „spolek“) a {{partner}} (dále „partner“) uzavírají tuto smlouvu.\n\n# Předmět spolupráce\n{{predmet}}\n\n# Doba trvání\n{{obdobi}}\n\n# Závěrečná ujednání\nZměny smlouvy vyžadují písemnou formu. Smlouva je vyhotovena ve dvou stejnopisech.\n\nV Praze dne {{datum}}\n\n___ za spolek\n___ za partnera',
 E'The Pupen student association and {{partner}} enter into this agreement.\n\n# Subject\n{{predmet}}\n\n# Term\n{{obdobi}}\n\n# Final provisions\nAmendments must be made in writing. Two counterparts are signed.\n\nPrague, {{datum}}\n\n___ for the association\n___ for the partner', false, '{Podpisy obou stran,Příloha s rozsahem plnění}'),
('room_loan', 'Výpůjčka místnosti', 'Room loan', 'Smlouva o výpůjčce místnosti', 'Room loan agreement',
 E'{{pujcitel}} přenechává studentskému spolku Pupen k bezplatnému užívání místnost {{mistnost}} v období {{obdobi}}.\n\nSpolek místnost vrátí ve stavu, v jakém ji převzal.\n\nV Praze dne {{datum}}\n\n___ půjčitel\n___ vypůjčitel',
 E'{{pujcitel}} lends room {{mistnost}} to the Pupen student association free of charge for {{obdobi}}.\n\nThe room will be returned in its original condition.\n\nPrague, {{datum}}\n\n___ lender\n___ borrower', false, '{Plánek místnosti}'),
('power_of_attorney', 'Plná moc', 'Power of attorney', 'Plná moc', 'Power of attorney',
 E'Studentský spolek Pupen tímto zmocňuje {{jmeno}}, aby za spolek {{ukon}}.\n\nPlná moc platí do {{platnost}}.\n\nV Praze dne {{datum}}\n\n___ zmocnitel\n___ zmocněnec',
 E'The Pupen student association authorises {{jmeno}} to {{ukon}} on its behalf.\n\nValid until {{platnost}}.\n\nPrague, {{datum}}\n\n___ principal\n___ agent', true, '{}'),
('donation', 'Darovací smlouva / potvrzení o daru', 'Donation confirmation', 'Potvrzení o přijetí daru', 'Donation receipt',
 E'Studentský spolek Pupen potvrzuje, že od {{darce}} přijal dar ve výši {{castka}} Kč (nebo věcný dar: {{predmet}}).\n\nDar bude použit na činnost spolku v souladu se stanovami.\n\nV Praze dne {{datum}}\n\n___ za spolek\n___ dárce',
 E'The Pupen student association confirms receiving a donation of CZK {{castka}} (or in kind: {{predmet}}) from {{darce}}.\n\nThe donation will be used for the association''s activities.\n\nPrague, {{datum}}\n\n___ for the association\n___ donor', true, '{}'),
('request_hall', 'Žádost o rezervaci auly', 'Hall booking request', 'Žádost o rezervaci prostor', 'Room booking request',
 E'Vážení,\n\nžádáme o rezervaci prostor {{mistnost}} v termínu {{termin}} pro akci {{akce}}.\nPředpokládaný počet účastníků: {{pocet_osob}}.\nOdpovědná osoba: {{jmeno}}.\n\nDěkujeme.\n\nV Praze dne {{datum}}\n\n___ za spolek Pupen',
 E'Dear Sir or Madam,\n\nwe request {{mistnost}} on {{termin}} for {{akce}}.\nExpected attendance: {{pocet_osob}}.\nResponsible person: {{jmeno}}.\n\nThank you.\n\nPrague, {{datum}}\n\n___ for Pupen', false, '{Popis akce,Rozpočet}'),
('request_support', 'Žádost o podporu akce', 'Event support request', 'Žádost o podporu akce', 'Event support request',
 E'Vážení,\n\nžádáme o podporu akce {{akce}} konané {{termin}} částkou {{castka}} Kč.\n\nPopis akce: {{predmet}}\n\nV Praze dne {{datum}}\n\n___ za spolek Pupen',
 E'Dear Sir or Madam,\n\nwe request CZK {{castka}} in support of {{akce}} on {{termin}}.\n\nAbout the event: {{predmet}}\n\nPrague, {{datum}}\n\n___ for Pupen', false, '{Rozpočet,Program}'),
('request_entry', 'Žádost o vstup do budovy', 'Building access request', 'Žádost o vstup do budovy', 'Building access request',
 E'Vážení,\n\nžádáme o umožnění vstupu do budovy {{budova}} v termínu {{termin}} pro tyto osoby: {{osoby}}.\nDůvod: {{predmet}}\n\nV Praze dne {{datum}}\n\n___ za spolek Pupen',
 E'Dear Sir or Madam,\n\nwe request access to {{budova}} on {{termin}} for: {{osoby}}.\nReason: {{predmet}}\n\nPrague, {{datum}}\n\n___ for Pupen', false, '{}'),
('grant_budget', 'Rozpočet a vyúčtování grantu', 'Grant budget and settlement', 'Rozpočet a vyúčtování grantu FAPPZ/ČZU', 'Grant budget and settlement',
 E'Projekt: {{akce}}\nObdobí: {{obdobi}}\nŘešitel: {{jmeno}}\n\n| Položka | Rozpočet (Kč) | Skutečnost (Kč) |\n| Materiál | | |\n| Služby | | |\n| Občerstvení | | |\n| Ostatní | | |\n| Celkem | {{castka}} | |\n\nV Praze dne {{datum}}\n\n___ řešitel\n___ pokladník',
 E'Project: {{akce}}\nPeriod: {{obdobi}}\nApplicant: {{jmeno}}\n\n| Item | Budget (CZK) | Actual (CZK) |\n| Material | | |\n| Services | | |\n| Refreshments | | |\n| Other | | |\n| Total | {{castka}} | |\n\nPrague, {{datum}}\n\n___ applicant\n___ treasurer', false, '{Kopie dokladů,Fotodokumentace}'),
('declaration', 'Čestné prohlášení o bezinfekčnosti', 'Health declaration', 'Čestné prohlášení účastníka', 'Participant declaration',
 E'Akce: {{akce}}\n\nJméno: ______________________\nDatum narození: ______________________\n\nProhlašuji, že netrpím příznaky infekčního onemocnění a zdravotní stav mi dovoluje účast.\n\n[ ] Souhlasím s pořízením fotografií z akce.\n[ ] Byl(a) jsem seznámen(a) s pravidly bezpečnosti.\n\nDatum: ______________________\n\n___ podpis účastníka',
 E'Event: {{akce}}\n\nName: ______________________\nDate of birth: ______________________\n\nI declare that I have no symptoms of an infectious disease and am fit to take part.\n\n[ ] I agree to photos being taken at the event.\n[ ] I have read the safety rules.\n\nDate: ______________________\n\n___ participant', false, '{}'),
('thank_you', 'Děkovný list', 'Letter of thanks', 'Poděkování', 'With thanks',
 E'# {{jmeno}}\n\nDěkujeme za podporu a spolupráci při {{akce}}. Vážíme si toho.\n\nV Praze dne {{datum}}\n\n___ za spolek Pupen',
 E'# {{jmeno}}\n\nThank you for your support and cooperation with {{akce}}. We appreciate it.\n\nPrague, {{datum}}\n\n___ for Pupen', false, '{}')
on conflict (key) do nothing;
