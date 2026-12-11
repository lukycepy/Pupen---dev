-- Menza a restaurace: provozovny, přepínače synchronizace (vše vypnuto), denní log a strukturovaná fakta menu.
BEGIN;

CREATE TABLE IF NOT EXISTS public.canteen_venues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  operator_name text,
  source_type text NOT NULL DEFAULT 'manual',
  external_id text,
  match_name text,
  source_url text,
  consent_status text NOT NULL DEFAULT 'pending',
  consent_note text,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  opening_hours text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT canteen_venues_name_chk CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  CONSTRAINT canteen_venues_source_chk CHECK (source_type IN ('food_czu', 'menicka_email', 'manual')),
  CONSTRAINT canteen_venues_consent_chk CHECK (consent_status IN ('pending', 'approved', 'manual_only'))
);
CREATE UNIQUE INDEX IF NOT EXISTS canteen_venues_name_uniq ON public.canteen_venues (lower(name));

CREATE TABLE IF NOT EXISTS public.canteen_sync_state (
  id smallint PRIMARY KEY DEFAULT 1,
  public_enabled boolean NOT NULL DEFAULT false,
  food_czu_enabled boolean NOT NULL DEFAULT false,
  menicka_email_enabled boolean NOT NULL DEFAULT false,
  paused_until timestamptz,
  last_error text,
  last_synced_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT canteen_sync_state_singleton CHECK (id = 1)
);
INSERT INTO public.canteen_sync_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.canteen_sync_runs (
  run_date date PRIMARY KEY,
  attempts integer NOT NULL DEFAULT 0,
  http_requests_count integer NOT NULL DEFAULT 0,
  synced_venue_ids uuid[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Rozšíření stávající tabulky menu (položky jsou strukturovaná fakta: category, name, allergens, price_regular, price_student)
ALTER TABLE public.canteen_menu_cache ADD COLUMN IF NOT EXISTS venue_id uuid REFERENCES public.canteen_venues(id) ON DELETE CASCADE;
ALTER TABLE public.canteen_menu_cache ADD COLUMN IF NOT EXISTS source_label text;
ALTER TABLE public.canteen_menu_cache ADD COLUMN IF NOT EXISTS fetched_at timestamptz;
CREATE INDEX IF NOT EXISTS canteen_menu_cache_venue_idx ON public.canteen_menu_cache (venue_id, menu_date DESC);

ALTER TABLE public.canteen_venues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canteen_sync_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canteen_sync_runs ENABLE ROW LEVEL SECURITY;

-- Seed: automatické zdroje zůstávají na 'pending' (bez souhlasu se nic nestahuje)
INSERT INTO public.canteen_venues (name, operator_name, source_type, source_url, consent_status, sort_order)
SELECT v.* FROM (VALUES
  ('Menza', 'Menza ČZU', 'food_czu', 'https://food.czu.cz/#/', 'pending', 10),
  ('Bistro u Ledňáčka', 'Bistro u Ledňáčka', 'food_czu', 'https://food.czu.cz/#/', 'pending', 20),
  ('Hodně Dobré Jídlo FAPPZ', 'Hodně Dobré Jídlo', 'food_czu', 'https://food.czu.cz/#/', 'pending', 30),
  ('Hodně Dobré Jídlo PEF', 'Hodně Dobré Jídlo', 'food_czu', 'https://food.czu.cz/#/', 'pending', 40),
  ('Klub C', 'Klub C', 'food_czu', 'https://food.czu.cz/#/', 'pending', 50)
) AS v(name, operator_name, source_type, source_url, consent_status, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM public.canteen_venues x WHERE lower(x.name) = lower(v.name));

INSERT INTO public.canteen_venues (name, operator_name, source_type, match_name, source_url, consent_status, sort_order)
SELECT 'Řeznictví u Rudolfa', 'Řeznictví u Rudolfa', 'menicka_email', 'Řeznictví u Rudolfa', 'https://www.menicka.cz/6382-reznictvi-u-rudolfa.html', 'pending', 60
WHERE NOT EXISTS (SELECT 1 FROM public.canteen_venues x WHERE lower(x.name) = lower('Řeznictví u Rudolfa'));

COMMIT;
NOTIFY pgrst, 'reload schema';
