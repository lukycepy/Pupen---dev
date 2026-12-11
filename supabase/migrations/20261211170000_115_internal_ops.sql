-- Interní provoz: evidence majetku a půjčovna, archiv dokumentů, checklisty akcí. Idempotentní.
SET client_min_messages = warning;
BEGIN;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_inventory boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_inventory boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_archive_docs boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_archive_docs boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL DEFAULT 'other',
  inventory_number text,
  location text,
  total_qty integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'ok',
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_items_category_chk CHECK (category IN ('tech','stand','promo','gastro','other')),
  CONSTRAINT inventory_items_status_chk CHECK (status IN ('ok','damaged','missing','retired')),
  CONSTRAINT inventory_items_qty_chk CHECK (total_qty >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS inventory_items_number_uq ON public.inventory_items (inventory_number) WHERE inventory_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.inventory_loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  borrower_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  borrower_name text,
  borrower_contact text,
  qty integer NOT NULL DEFAULT 1,
  date_from date NOT NULL,
  date_to date NOT NULL,
  purpose text,
  status text NOT NULL DEFAULT 'requested',
  return_note text,
  returned_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_loans_status_chk CHECK (status IN ('requested','borrowed','returned','overdue','rejected')),
  CONSTRAINT inventory_loans_qty_chk CHECK (qty > 0),
  CONSTRAINT inventory_loans_dates_chk CHECK (date_to >= date_from)
);
CREATE INDEX IF NOT EXISTS inventory_loans_item_idx ON public.inventory_loans (item_id, status);
CREATE INDEX IF NOT EXISTS inventory_loans_user_idx ON public.inventory_loans (borrower_user_id);

CREATE TABLE IF NOT EXISTS public.archive_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  category text NOT NULL DEFAULT 'minutes',
  year integer NOT NULL,
  visibility text NOT NULL DEFAULT 'members',
  file_url text NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT archive_documents_category_chk CHECK (category IN ('minutes','annual_report','statutes','contract','template')),
  CONSTRAINT archive_documents_visibility_chk CHECK (visibility IN ('public','members','board'))
);
CREATE INDEX IF NOT EXISTS archive_documents_filter_idx ON public.archive_documents (visibility, category, year DESC);

CREATE TABLE IF NOT EXISTS public.event_checklist_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.event_checklists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  title text NOT NULL,
  assignee text,
  due_date date,
  done boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS event_checklists_event_idx ON public.event_checklists (event_id, sort_order);

ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.archive_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_checklist_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_checklists ENABLE ROW LEVEL SECURITY;

INSERT INTO public.event_checklist_templates (name, items) VALUES
 ('Venkovní akce', '["Povolení a nahlášení akce","Zajištění stánků a stanů","Elektřina a prodlužovačky","Počasí – plán B","Obsluha a směny","Úklid a odpadky","Lékárnička a první pomoc","Propagace a plakáty"]'::jsonb),
 ('Ples', '["Rezervace sálu","Hudba / kapela","Catering a bar","Tombola – dary a losy","Výzdoba","Prodej vstupenek","Šatna a obsluha","Moderátor a program","Fotograf"]'::jsonb),
 ('Beseda', '["Pozvání hosta","Rezervace místnosti","Technika (projektor, mikrofon)","Propagace","Občerstvení","Zpětná vazba po akci"]'::jsonb)
ON CONFLICT (name) DO NOTHING;

COMMIT;
