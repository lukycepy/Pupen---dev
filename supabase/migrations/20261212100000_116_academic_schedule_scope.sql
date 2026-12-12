-- Harmonogram roku: působnost (ČZU / fakulty), forma studia, akademický rok a zdrojový dokument.
ALTER TABLE public.academic_schedule ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'CZU';
ALTER TABLE public.academic_schedule ADD COLUMN IF NOT EXISTS study_form text NOT NULL DEFAULT 'all';
ALTER TABLE public.academic_schedule ADD COLUMN IF NOT EXISTS academic_year text;
ALTER TABLE public.academic_schedule ADD COLUMN IF NOT EXISTS end_date date;
ALTER TABLE public.academic_schedule ADD COLUMN IF NOT EXISTS source_document text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'academic_schedule_scope_check') THEN
    ALTER TABLE public.academic_schedule
      ADD CONSTRAINT academic_schedule_scope_check
      CHECK (scope IN ('CZU','FAPPZ','PEF','TF','FLD','FZP','FTZ','IVP','OTHER'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'academic_schedule_study_form_check') THEN
    ALTER TABLE public.academic_schedule
      ADD CONSTRAINT academic_schedule_study_form_check
      CHECK (study_form IN ('all','full_time','combined'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS academic_schedule_scope_start_idx ON public.academic_schedule (scope, start_date);
CREATE INDEX IF NOT EXISTS academic_schedule_year_idx ON public.academic_schedule (academic_year);

NOTIFY pgrst, 'reload schema';
