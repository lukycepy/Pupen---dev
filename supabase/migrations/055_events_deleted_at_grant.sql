-- Veřejné čtení akcí filtruje `deleted_at is null`, ale migrace 005 na sloupec nedala právo (42501 „permission denied“).
-- Smazané řádky dál skrývá RLS politika events_select_visible.
grant select (deleted_at) on public.events to anon, authenticated;
