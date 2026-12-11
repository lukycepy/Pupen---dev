-- PR, média a UX: link-in-bio (/ig), press kit (/pro-media). Idempotentní.
SET client_min_messages = warning;
BEGIN;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_view_pr boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_edit_pr boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.ig_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_cs text NOT NULL,
  title_en text,
  url text NOT NULL,
  icon text,
  highlight boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  clicks_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ig_links_title_chk CHECK (length(btrim(title_cs)) BETWEEN 1 AND 120),
  CONSTRAINT ig_links_url_chk CHECK (length(url) BETWEEN 1 AND 500)
);
CREATE INDEX IF NOT EXISTS ig_links_sort_idx ON public.ig_links (sort_order, created_at);

-- kind: stat | file | link | contact | color
CREATE TABLE IF NOT EXISTS public.press_kit_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL DEFAULT 'file',
  label_cs text NOT NULL,
  label_en text,
  value text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT press_kit_items_kind_chk CHECK (kind IN ('stat','file','link','contact','color'))
);
CREATE INDEX IF NOT EXISTS press_kit_items_sort_idx ON public.press_kit_items (kind, sort_order);

ALTER TABLE public.ig_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.press_kit_items ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.ig_link_click(p_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ UPDATE public.ig_links SET clicks_count = clicks_count + 1 WHERE id = p_id AND is_active; $$;
REVOKE ALL ON FUNCTION public.ig_link_click(uuid) FROM PUBLIC, anon, authenticated;

INSERT INTO public.press_kit_items (kind, label_cs, label_en, value, sort_order)
SELECT * FROM (VALUES
  ('color','Pupen zelená','Pupen green','#16a34a',10),
  ('color','Černá','Black','#000000',20),
  ('color','Bílá','White','#ffffff',30),
  ('file','Logo spolku (PNG)','Association logo (PNG)','/logo.png',10),
  ('contact','Kontakt pro média a partnerství','Media & partnership contact','info@pupen.org',10)
) v(kind,label_cs,label_en,value,sort_order)
WHERE NOT EXISTS (SELECT 1 FROM public.press_kit_items);

COMMIT;
