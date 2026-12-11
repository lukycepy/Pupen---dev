-- Velké akce: živý harmonogram, tombola, sponzoři akce, moderovaná fotostěna. Idempotentní.
SET client_min_messages = warning;
BEGIN;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_event_live boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_event_live boolean NOT NULL DEFAULT false;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS wall_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.event_schedule_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  title_cs text NOT NULL,
  title_en text,
  stage text,
  description text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS event_schedule_items_event_idx ON public.event_schedule_items (event_id, starts_at);

CREATE TABLE IF NOT EXISTS public.event_raffle_prizes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  prize_name text NOT NULL,
  donor text,
  winning_ticket_number text,
  status text NOT NULL DEFAULT 'pending',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_raffle_prizes_status_chk CHECK (status IN ('pending','drawn','claimed'))
);
CREATE INDEX IF NOT EXISTS event_raffle_prizes_event_idx ON public.event_raffle_prizes (event_id, sort_order);

CREATE TABLE IF NOT EXISTS public.event_sponsors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  name text NOT NULL,
  tier text NOT NULL DEFAULT 'partner',
  logo_url text,
  website_url text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_sponsors_tier_chk CHECK (tier IN ('general','main','partner','raffle_donor'))
);
CREATE INDEX IF NOT EXISTS event_sponsors_event_idx ON public.event_sponsors (event_id, sort_order);

CREATE TABLE IF NOT EXISTS public.event_wall_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  caption text,
  author_nick text,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_wall_photos_status_chk CHECK (status IN ('pending','approved','rejected'))
);
CREATE INDEX IF NOT EXISTS event_wall_photos_event_idx ON public.event_wall_photos (event_id, status, created_at DESC);

-- Přístup jen přes server (service role); RLS bez veřejných politik.
ALTER TABLE public.event_schedule_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_raffle_prizes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_sponsors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_wall_photos ENABLE ROW LEVEL SECURITY;

INSERT INTO storage.buckets (id, name, public)
VALUES ('event_wall', 'event_wall', true)
ON CONFLICT (id) DO NOTHING;

COMMIT;
