-- Dotazy z publika, zasedací pořádek a seznam hostů na ples, patroni pro prváky, semestrální výzvy.
-- Všechny tabulky jsou přístupné jen přes API (service role); RLS zapnuté bez veřejných politik. Idempotentní.
SET client_min_messages = warning;
BEGIN;

-- Oprávnění nových admin sekcí
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_ball boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_ball boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_mentoring boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_mentoring boolean NOT NULL DEFAULT false;

-- Přepínače u akce
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS questions_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS seating_enabled boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------
-- Dotazy z publika
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  question_text text NOT NULL,
  author_name text,
  upvotes int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  is_pinned boolean NOT NULL DEFAULT false,
  ip_hash text,
  answered_at timestamptz,
  moderated_by_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_questions_status_chk CHECK (status IN ('pending','approved','answered','hidden')),
  CONSTRAINT event_questions_text_chk CHECK (char_length(question_text) BETWEEN 3 AND 500)
);
CREATE INDEX IF NOT EXISTS event_questions_event_idx ON public.event_questions (event_id, status, upvotes DESC, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS event_questions_one_pinned_uq ON public.event_questions (event_id) WHERE is_pinned;

CREATE TABLE IF NOT EXISTS public.event_question_votes (
  question_id uuid NOT NULL REFERENCES public.event_questions(id) ON DELETE CASCADE,
  voter_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (question_id, voter_hash)
);

CREATE OR REPLACE FUNCTION public.event_question_votes_sync() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.event_questions SET upvotes = upvotes + 1 WHERE id = NEW.question_id;
    RETURN NEW;
  END IF;
  UPDATE public.event_questions SET upvotes = GREATEST(upvotes - 1, 0) WHERE id = OLD.question_id;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS event_question_votes_sync_trg ON public.event_question_votes;
CREATE TRIGGER event_question_votes_sync_trg AFTER INSERT OR DELETE ON public.event_question_votes
  FOR EACH ROW EXECUTE FUNCTION public.event_question_votes_sync();

-- ---------------------------------------------------------------------
-- Ples: stoly, místa, seznam hostů, rezervace stolů
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  table_number int NOT NULL,
  label text,
  capacity int NOT NULL DEFAULT 8,
  zone text NOT NULL DEFAULT 'main_hall',
  pos_x int NOT NULL DEFAULT 0,
  pos_y int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'available',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_tables_zone_chk CHECK (zone IN ('main_hall','balcony','vip')),
  CONSTRAINT event_tables_status_chk CHECK (status IN ('available','reserved','blocked')),
  CONSTRAINT event_tables_capacity_chk CHECK (capacity BETWEEN 1 AND 40),
  CONSTRAINT event_tables_pos_chk CHECK (pos_x BETWEEN 0 AND 100 AND pos_y BETWEEN 0 AND 100)
);
CREATE UNIQUE INDEX IF NOT EXISTS event_tables_number_uq ON public.event_tables (event_id, table_number);

CREATE TABLE IF NOT EXISTS public.event_table_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  table_id uuid REFERENCES public.event_tables(id) ON DELETE SET NULL,
  group_name text NOT NULL,
  contact_name text NOT NULL,
  contact_email text NOT NULL,
  seats_requested int NOT NULL DEFAULT 1,
  whole_table boolean NOT NULL DEFAULT false,
  note text,
  status text NOT NULL DEFAULT 'pending',
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decided_by_email text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_table_bookings_status_chk CHECK (status IN ('pending','confirmed','rejected','cancelled')),
  CONSTRAINT event_table_bookings_seats_chk CHECK (seats_requested BETWEEN 1 AND 40)
);
CREATE INDEX IF NOT EXISTS event_table_bookings_event_idx ON public.event_table_bookings (event_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS event_table_bookings_table_idx ON public.event_table_bookings (table_id);

CREATE TABLE IF NOT EXISTS public.event_guestlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  guest_name text NOT NULL,
  guest_email text,
  group_name text,
  is_vip boolean NOT NULL DEFAULT false,
  vip_note text,
  booking_id uuid REFERENCES public.event_table_bookings(id) ON DELETE SET NULL,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  checked_in_at timestamptz,
  checked_in_by_email text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS event_guestlist_event_idx ON public.event_guestlist (event_id, guest_name);
CREATE INDEX IF NOT EXISTS event_guestlist_vip_idx ON public.event_guestlist (event_id) WHERE is_vip;
CREATE INDEX IF NOT EXISTS event_guestlist_booking_idx ON public.event_guestlist (booking_id);

CREATE TABLE IF NOT EXISTS public.event_seats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  table_id uuid NOT NULL REFERENCES public.event_tables(id) ON DELETE CASCADE,
  seat_number int NOT NULL,
  guest_id uuid NOT NULL REFERENCES public.event_guestlist(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_seats_number_chk CHECK (seat_number >= 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS event_seats_table_seat_uq ON public.event_seats (table_id, seat_number);
CREATE UNIQUE INDEX IF NOT EXISTS event_seats_guest_uq ON public.event_seats (guest_id);
CREATE INDEX IF NOT EXISTS event_seats_event_idx ON public.event_seats (event_id);

-- ---------------------------------------------------------------------
-- Patroni pro prváky
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.freshman_mentors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  name text NOT NULL,
  email text NOT NULL,
  program text NOT NULL,
  study_year int NOT NULL DEFAULT 2,
  bio text,
  contact text,
  max_mentees int NOT NULL DEFAULT 3,
  status text NOT NULL DEFAULT 'pending',
  decided_by_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT freshman_mentors_status_chk CHECK (status IN ('pending','approved','paused','rejected')),
  CONSTRAINT freshman_mentors_year_chk CHECK (study_year BETWEEN 1 AND 10),
  CONSTRAINT freshman_mentors_max_chk CHECK (max_mentees BETWEEN 1 AND 20)
);
CREATE INDEX IF NOT EXISTS freshman_mentors_status_idx ON public.freshman_mentors (status, program);
CREATE UNIQUE INDEX IF NOT EXISTS freshman_mentors_email_uq ON public.freshman_mentors (lower(email));

CREATE TABLE IF NOT EXISTS public.freshman_mentee_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  name text NOT NULL,
  email text NOT NULL,
  program text NOT NULL,
  help_with text,
  status text NOT NULL DEFAULT 'pending',
  mentor_id uuid REFERENCES public.freshman_mentors(id) ON DELETE SET NULL,
  matched_at timestamptz,
  matched_by_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT freshman_mentee_requests_status_chk CHECK (status IN ('pending','matched','closed'))
);
CREATE INDEX IF NOT EXISTS freshman_mentee_requests_status_idx ON public.freshman_mentee_requests (status, created_at);
CREATE INDEX IF NOT EXISTS freshman_mentee_requests_mentor_idx ON public.freshman_mentee_requests (mentor_id);

-- ---------------------------------------------------------------------
-- Semestrální výzvy
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.semester_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_cs text NOT NULL,
  title_en text,
  description_cs text,
  description_en text,
  semester text NOT NULL,
  reward_points int NOT NULL DEFAULT 20,
  target_count int NOT NULL DEFAULT 1,
  due_date date,
  auto_approve boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT semester_challenges_points_chk CHECK (reward_points BETWEEN 0 AND 10000),
  CONSTRAINT semester_challenges_target_chk CHECK (target_count BETWEEN 1 AND 100)
);
CREATE INDEX IF NOT EXISTS semester_challenges_active_idx ON public.semester_challenges (is_active, semester, sort_order);

CREATE TABLE IF NOT EXISTS public.challenge_completions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_id uuid NOT NULL REFERENCES public.semester_challenges(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  note text,
  proof_url text,
  status text NOT NULL DEFAULT 'pending',
  decided_by_email text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT challenge_completions_status_chk CHECK (status IN ('pending','approved','rejected'))
);
CREATE INDEX IF NOT EXISTS challenge_completions_user_idx ON public.challenge_completions (user_id, challenge_id);
CREATE INDEX IF NOT EXISTS challenge_completions_pending_idx ON public.challenge_completions (status, created_at) WHERE status = 'pending';

-- Odměna za výzvu se připíše jednomu členovi jen jednou.
CREATE UNIQUE INDEX IF NOT EXISTS point_ledger_challenge_once_uq ON public.point_ledger (user_id, ref_id) WHERE ref_type = 'challenge';

-- ---------------------------------------------------------------------
-- RLS: přístup výhradně přes serverové API
-- ---------------------------------------------------------------------
ALTER TABLE public.event_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_question_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_table_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_guestlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_seats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.freshman_mentors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.freshman_mentee_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.semester_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.challenge_completions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.event_questions, public.event_question_votes, public.event_tables, public.event_table_bookings,
  public.event_guestlist, public.event_seats, public.freshman_mentors, public.freshman_mentee_requests,
  public.semester_challenges, public.challenge_completions FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.event_question_votes_sync() FROM PUBLIC, anon, authenticated;

COMMIT;
