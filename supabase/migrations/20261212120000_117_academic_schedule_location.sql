-- Harmonogram: místo konání / místnosti termínu (vytěžené z PDF nebo zadané ručně)
ALTER TABLE public.academic_schedule ADD COLUMN IF NOT EXISTS location text;
COMMENT ON COLUMN public.academic_schedule.location IS 'Místo konání / místnosti (např. Aula, A IV, cvič. FAPPZ)';
