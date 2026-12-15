-- 022_voting_tiebreak_attachments.sql: hlasování (Modul 4).
--   VOT-037 rozhodující hlas předsedy při rovnosti hlasů (zapisuje se otevřeně jako samostatné rozhodnutí, ne jako hlas),
--   VOT-024 přílohy bodu (odkazy na interní dokumenty členů, PDF zůstávají v privátním bucketu).
-- Vše výchozí prázdné (CUST-001). Idempotentní; bez BEGIN/COMMIT.

alter table public.voting_questions add column if not exists tiebreak_option text check (tiebreak_option is null or length(tiebreak_option) between 2 and 16);
alter table public.voting_questions add column if not exists tiebreak_by uuid references public.profiles (id) on delete set null;
alter table public.voting_questions add column if not exists tiebreak_at timestamptz;

-- Přílohy: pole { document_id } odkazující na member_documents (viditelné jen členům přes RLS dokumentů).
alter table public.voting_questions add column if not exists attachments jsonb not null default '[]'::jsonb;
alter table public.voting_questions drop constraint if exists voting_questions_attachments_check;
alter table public.voting_questions add constraint voting_questions_attachments_check check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 10);

-- Rozhodnutí předsedy smí vzniknout jen u uzavřeného bodu a nelze ho měnit zpětně (audit v admin_audit_logs).
create or replace function public.voting_questions_tiebreak_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.tiebreak_option is distinct from old.tiebreak_option then
    if old.tiebreak_option is not null then
      raise exception 'tiebreak_immutable';
    end if;
    if new.status <> 'closed' then
      raise exception 'tiebreak_requires_closed';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists voting_questions_tiebreak_guard on public.voting_questions;
create trigger voting_questions_tiebreak_guard
  before update on public.voting_questions
  for each row execute function public.voting_questions_tiebreak_guard();
