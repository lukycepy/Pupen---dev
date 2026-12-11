-- =====================================================================
-- Studentský servis: menu menzy a bufetů, doučování, vrstvy mapy kampusu
-- Idempotentní.
-- =====================================================================
SET client_min_messages = warning;
BEGIN;

-- Oprávnění pro nové admin moduly
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_canteen boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_canteen boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_tutoring boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_tutoring boolean NOT NULL DEFAULT false;

-- Denní menu (cache + ruční import)
CREATE TABLE IF NOT EXISTS public.canteen_menu_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_date date NOT NULL,
  venue text NOT NULL,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  source text NOT NULL DEFAULT 'manual',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by_email text,
  CONSTRAINT canteen_menu_cache_venue_chk CHECK (length(btrim(venue)) BETWEEN 1 AND 120),
  CONSTRAINT canteen_menu_cache_uniq UNIQUE (menu_date, venue)
);
CREATE INDEX IF NOT EXISTS canteen_menu_cache_date_idx ON public.canteen_menu_cache (menu_date DESC);

-- Doučování
CREATE TABLE IF NOT EXISTS public.tutoring_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL DEFAULT 'offer',
  subject text NOT NULL,
  faculty text,
  price_czk integer,
  price_note text,
  author_name text NOT NULL,
  contact text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'pending',
  moderated_by_email text,
  moderated_at timestamptz,
  CONSTRAINT tutoring_offers_kind_chk CHECK (kind IN ('offer', 'request')),
  CONSTRAINT tutoring_offers_status_chk CHECK (status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT tutoring_offers_price_chk CHECK (price_czk IS NULL OR price_czk BETWEEN 0 AND 100000)
);
CREATE INDEX IF NOT EXISTS tutoring_offers_status_idx ON public.tutoring_offers (status, created_at DESC);

ALTER TABLE public.canteen_menu_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tutoring_offers ENABLE ROW LEVEL SECURITY;

-- Kategorie a body mapy (souřadnice jsou orientační, upřesní správce v adminu)
INSERT INTO public.campus_map_categories (name, icon_name) VALUES
  ('AED', 'HeartPulse'),
  ('Klidové zóny', 'Trees'),
  ('Mikrovlnky', 'Microwave'),
  ('Pítka', 'Droplets'),
  ('Výdejní boxy', 'Package')
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.campus_map_points (name, name_en, building_code, category, description, description_en, lat, lng, icon_name)
SELECT v.* FROM (VALUES
  ('AED – hlavní budova PEF', 'AED – PEF main building', 'PEF', 'AED', 'Defibrilátor u vstupu do budovy.', 'Defibrillator at the building entrance.', 50.1296::float8, 14.3731::float8, 'HeartPulse'),
  ('AED – budova TF', 'AED – TF building', 'TF', 'AED', 'Defibrilátor na vrátnici.', 'Defibrillator at the reception desk.', 50.1282::float8, 14.3744::float8, 'HeartPulse'),
  ('AED – menza', 'AED – canteen', 'Menza', 'AED', 'Defibrilátor ve vstupní hale menzy.', 'Defibrillator in the canteen lobby.', 50.1287::float8, 14.3718::float8, 'HeartPulse'),
  ('Klidová zóna – park u rybníka', 'Quiet zone – pond park', NULL, 'Klidové zóny', 'Lavičky a stín, ideální na učení venku.', 'Benches and shade, great for studying outdoors.', 50.1301::float8, 14.3712::float8, 'Trees'),
  ('Klidová zóna – knihovna', 'Quiet zone – library', 'Knihovna', 'Klidové zóny', 'Tichá studovna bez telefonování.', 'Silent study room, no phone calls.', 50.1291::float8, 14.3727::float8, 'Trees'),
  ('Mikrovlnka – menza', 'Microwave – canteen', 'Menza', 'Mikrovlnky', 'Mikrovlnky pro studenty v jídelně.', 'Microwaves for students in the dining hall.', 50.1288::float8, 14.3720::float8, 'Microwave'),
  ('Mikrovlnka – PEF', 'Microwave – PEF', 'PEF', 'Mikrovlnky', 'Mikrovlnka v přízemí u studentské zóny.', 'Microwave on the ground floor near the student zone.', 50.1295::float8, 14.3733::float8, 'Microwave'),
  ('Pítko – hlavní budova PEF', 'Water fountain – PEF main building', 'PEF', 'Pítka', 'Pítko s filtrovanou vodou na chodbě.', 'Filtered water fountain in the corridor.', 50.1297::float8, 14.3729::float8, 'Droplets'),
  ('Pítko – TF', 'Water fountain – TF', 'TF', 'Pítka', 'Pítko v přízemí.', 'Water fountain on the ground floor.', 50.1283::float8, 14.3746::float8, 'Droplets'),
  ('Z-BOX – kampus', 'Z-BOX – campus', NULL, 'Výdejní boxy', 'Výdejní box Zásilkovny.', 'Zásilkovna parcel locker.', 50.1292::float8, 14.3749::float8, 'Package'),
  ('AlzaBox – kampus', 'AlzaBox – campus', NULL, 'Výdejní boxy', 'Výdejní box Alzy.', 'Alza parcel locker.', 50.1278::float8, 14.3736::float8, 'Package')
) AS v(name, name_en, building_code, category, description, description_en, lat, lng, icon_name)
WHERE NOT EXISTS (SELECT 1 FROM public.campus_map_points p WHERE p.name = v.name);

COMMIT;
NOTIFY pgrst, 'reload schema';
