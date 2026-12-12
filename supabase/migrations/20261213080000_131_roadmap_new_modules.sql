-- =====================================================================
-- Roadmapa: položky a auto_checks pro nově implementované moduly, které
-- v roadmap_items chyběly (scripts/sync-roadmap.mjs mapování čte z DB).
-- Apple/Google Wallet už má položku `wallet-passes`.
-- Vkládá se jako planned; stav a progress dopočítá `node scripts/sync-roadmap.mjs`.
-- Idempotentní (seed_key).
-- =====================================================================
SET client_min_messages = warning;
BEGIN;

INSERT INTO public.roadmap_items (seed_key, category_id, title_cs, description_cs, title_en, description_en, status, progress, sort_order, is_public, auto_checks)
SELECT s.seed_key, c.id, s.title_cs, s.description_cs, s.title_en, s.description_en, 'planned', 0, s.sort_order, true, s.auto_checks::jsonb
FROM (VALUES
  ('offline-qr-checkin', 'akce-dobrovolnici', 'Odbavení QR vstupenek i bez signálu',
   'Skener u vstupu funguje offline a záznamy se po připojení doplní na server.',
   'Offline QR check-in', 'The door scanner works offline and syncs its records once back online.', 900,
   '{"files":["lib/tickets/offline-checkin.ts","app/[lang]/admin/dashboard/components/CheckInScanner.tsx","app/api/admin/tickets/offline-manifest/route.ts","app/api/admin/tickets/offline-sync/route.ts"],"tables":["rsvp_checkins"]}'),
  ('secret-voting', 'sprava-spolku', 'Tajné hlasování podle rolí',
   'Anonymní hlasovací lístky, okruh voličů podle rolí, zastoupení na plnou moc a protokol v PDF.',
   'Secret ballot by role', 'Anonymous ballots, role-based electorate, proxies and a PDF record.', 910,
   '{"files":["lib/voting/votes.ts","app/api/voting/[id]/ballot/route.ts","app/api/admin/voting/route.ts","app/[lang]/admin/dashboard/components/VotingTab.tsx"],"tables":["voting_ballots","voting_participation"]}'),
  ('e2e-member-chat', 'komunita-gamifikace', 'Šifrovaný chat členů',
   'Zprávy mezi členy šifrované end-to-end, server je nečte.',
   'Encrypted member chat', 'End-to-end encrypted messages between members that the server cannot read.', 920,
   '{"files":["lib/e2e/crypto.ts","app/[lang]/clen/components/MemberE2EChatTab.tsx","app/api/member/e2e/messages/route.ts"],"tables":["user_e2e_keys","e2e_chat_messages"]}'),
  ('pupen-inteligence', 'automatizace', 'Pupen Inteligence',
   'Vlastní asistent, který odpovídá z obsahu webu a dokumentů spolku.',
   'Pupen Intelligence', 'A self-hosted assistant answering from the association''s website and documents.', 930,
   '{"files":["lib/ai/pi.ts","lib/ai/indexer.ts","app/api/pi/chat/route.ts","app/[lang]/admin/dashboard/components/PiAdminPanel.tsx"],"tables":["pi_knowledge_chunks"]}'),
  ('legal-gdpr-revision', 'bezpecnost-gdpr', 'Revize právních dokumentů a GDPR',
   'Aktualizované zásady ochrany osobních údajů, podmínky a správa souhlasů.',
   'Legal and GDPR review', 'Updated privacy policy, terms and consent management.', 940,
   '{"files":["lib/legal/documents.ts","app/[lang]/components/LegalDocumentView.tsx","app/[lang]/obchodni-podminky/page.tsx","app/[lang]/ochrana-soukromi/page.tsx","app/api/member/gdpr/consents/route.ts"],"tables":["consent_log","gdpr_requests"]}')
) AS s(seed_key, cat_slug, title_cs, description_cs, title_en, description_en, sort_order, auto_checks)
JOIN public.roadmap_categories c ON c.slug = s.cat_slug
ON CONFLICT (seed_key) WHERE seed_key IS NOT NULL DO NOTHING;

COMMIT;
