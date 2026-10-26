# Produktionsberedskap & Säkerhetschecklista — Svetskollen

Denna checklista dokumenterar alla krav och kontroller som måste verifieras innan kontrollerad produktionssättning av Svetskollen och modulen **Heta Arbeten**.

---

## 1. Databas- och migrationskontroller (Supabase PostgreSQL)
- [ ] **Säkerhetskopia före migration:** Skapa en verifierad snapshot/backup av databasen i Supabase innan migrationer körs.
- [ ] **Kör i staging först:** Kör migrationen `supabase/migrations/20261026000000_hot_work_permits.sql` i en isolerad staging-/testdatabas först och verifiera med `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_smoke.sql`.
- [ ] **Oförändrade historiska migrationer:** Bekräfta att `20261024000000_init.sql` och `20261025000000_form_settings.sql` är oförändrade och att alla nya tabeller, triggers, RLS-policyer och RPC-funktioner ligger i `20261026000000_hot_work_permits.sql`.
- [ ] **Verifiera atomiska RPC-funktioner:** Bekräfta att funktionerna `create_hot_work_permit_atomic`, `start_hot_work_fire_watch_atomic`, `complete_hot_work_fire_watch_atomic` och `revoke_hot_work_permit_atomic` finns i schemat `public` och att `anon`/`public` saknar `EXECUTE`-behörighet.
- [ ] **Låsning av signerade poster:** Kör `supabase/migrations/20261027000000_record_locking.sql` efter `20261026000000_hot_work_permits.sql`. Bekräfta att policyn `signatures_insert` är borttagen och att `review_inspection_atomic` och `update_deviation_status_atomic` finns utan `EXECUTE` för `anon`/`public`.
- [ ] **Avaktivering:** Avaktivera ett testkonto och bekräfta att det varken kan logga in eller läsa några rader.

---

## 2. RLS- och behörighetskontroller
- [ ] **RLS aktiverat på samtliga tabeller:** Verifiera att RLS är aktiverat (`rowsecurity = true`) på `companies`, `users`, `projects`, `materials`, `weld_reports`, `deviations`, `hot_work_permits`, `signatures`, `audit_log` samt `storage.objects`.
- [ ] **Skydd mot direkt UPDATE-bypass:** Bekräfta att `hot_work_permits_update` RLS-policyn nekar vanliga svetsare direkt UPDATE, och att triggern `hot_work_permit_guard()` blockerar direkt modifiering av `status`, `work_ended_at`, `post_watch_completed_at`, `post_watch_completed_by`, `revoked_at`, `revoked_by` och `revoked_reason` utanför de atomiska RPC-funktionerna (via `app.hot_work_rpc_active`).
- [ ] **Brandvaktens identitetskontroll:**
  - Om `fire_watch_user_id` är satt: Endast den specifika användaren eller en arbetsledare/admin kan signera efterbevakning.
  - Om `fire_watch_user_id` är null (extern part): Endast en arbetsledare eller admin kan attestera och signera efterbevakningen.
- [ ] **SECURITY DEFINER & `search_path`:** Bekräfta att alla `SECURITY DEFINER`-funktioner (`auth_company_id`, `auth_role`, `is_manager`, `assert_same_company`, `write_audit_log`, `register_pdf_export`) har `set search_path = public, pg_temp` och att `assert_same_company` nekar anrop över företagsgränsen (`p_company <> auth_company_id()`).
- [ ] **Signaturintegritet:** Bekräfta att unik indexering `signatures_unique_image_idx` på `signatures(signature_image_url)` och triggern `signatures_immutable` är aktiva så att en signatur aldrig kan återanvändas, ändras eller flyttas mellan poster.
- [ ] **Fältlåsning efter utfärdande:** Bekräfta att kritiska fält på `hot_work_permits` är låsta efter utfärdande och att avslutade (`completed`) eller återkallade (`revoked`) tillstånd inte kan ändras.

---

## 3. Miljövariabler och hemligheter
- [ ] `NEXT_PUBLIC_SUPABASE_URL`: Satt till produktionsprojektets Supabase-URL.
- [ ] `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Satt till projektets publika anon-nyckel (endast RLS-begränsad åtkomst).
- [ ] `SUPABASE_SERVICE_ROLE_KEY`: **Endast konfigurerad som serverhemlighet** i Vercel (aldrig med `NEXT_PUBLIC_`-prefix, aldrig i klientkod eller git).
- [ ] `IP_HASH_SECRET`: Slumpmässig kryptografisk sträng (minst 32 tecken) satt i produktionsmiljön för anonymiserad IP-hashning vid signering.
- [ ] `ALLOW_LOCAL_SEED`: Måste vara **avstängd/ej satt** (`false`) i produktion så att `scripts/seed.ts` aldrig kan köras mot produktionsdatabasen.

---

## 4. Verifieringsmodell för Heta Arbeten-certifikat
- [ ] **Tredelad verifieringsmodell:**
  1. `manual_check` (*Manuell kontroll dokumenterad av tillståndsansvarig*): Standardläge när extern API-integration saknas. Loggar kontrollkälla (`manual_id06_portal`, `manual_sbf_portal`, `manual_physical_card`), kontrollant (`verified_by`) och tidpunkt (`verified_at`). Beskrivs aldrig som extern API-verifiering.
  2. `external_verified` (*Extern verifiering via auktoriserad API-integration*): Kan aldrig sättas av klientinput (blockeras av både Zod-schema, Server Action och databastrigger för `authenticated`). Kräver en faktisk, licensierad serverintegration (`HOT_WORK_EXTERNAL_VERIFY_ENABLED=true`).
  3. `unverified` (*Ej verifierat certifikat*): Blockeras alltid från att utfärda tillstånd.

---

## 5. Efterbevakningsregel och auktoritativ servertid
- [ ] **Konfigurerbar verksamhetsregel:** Standardvärdet är `SBF 2023:1 (minst 60 min)`, men både regeltext (`post_watch_regulation`) och minutkrav (`post_watch_minutes`, 15–1440 min) kan anpassas efter kundens/försäkringsbolagets gällande villkor vid utfärdande.
- [ ] **Auktoritativ servertid:** Start av efterbevakning (`work_ended_at`) och slutförande (`post_watch_completed_at`) sätts av PostgreSQL (`now()`). Databastriggern och RPC-funktionen blockerar slutförande tills `now() >= work_ended_at + make_interval(mins => post_watch_minutes)` och giltig signatur efter `work_ended_at` finns.
- [ ] **Juridisk avgränsning:** Systemet ger tekniskt processtöd och spårbarhet men ersätter inte tillståndsansvarigs och brandvakts fysiska kontroll på arbetsplatsen enligt gällande försäkringsvillkor.

---

## 6. Loggning, övervakning, backup och rollback-plan
- [ ] **Revisionslogg (`audit_log`):** Verifiera att alla insättningar, statusändringar, återkallelser och PDF-exporter på `hot_work_permits` loggas automatiskt i `audit_log`.
- [ ] **Återställningsplan (Rollback):**
  - Vid applikationsfel i Vercel: Rulla omedelbart tillbaka till föregående verifierade deployment i Vercel Dashboard.
  - Vid migrationsfel i staging/produktion: Återställ från tagen databassnapshot eller spärra tabellen via RLS (`REVOKE ALL ON hot_work_permits FROM authenticated`) utan att radera befintliga revisionsdata.
