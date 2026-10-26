# Heta Arbeten — Säkerhetshärdning & Produktionsarkitektur

Detta dokument sammanfattar den genomförda säkerhetshärdningen av modulen **Heta Arbeten** i Svetskollen på branchen `fix/hot-work-security`.

---

## 1. Genomförda säkerhetsåtgärder

### A. Skydd mot direkt UPDATE-bypass och metadataförfalskning
1. **RLS-policy `hot_work_permits_update`:**
   - Vanliga svetsare (`role = 'welder'`) nekas direkt UPDATE på `hot_work_permits`. Om en svetsare anropar `PATCH /rest/v1/hot_work_permits` filtrerar RLS bort alla rader (0 rader uppdateras).
   - Arbetsledare (`admin`, `supervisor`) tillåts uppdatera fria metadatafält (t.ex. `notes`).
2. **Databastrigger `hot_work_permit_guard()` och transaktionsflagga:**
   - Kritiska livscykelfält (`status`, `work_ended_at`, `post_watch_completed_at`, `post_watch_completed_by`, `revoked_at`, `revoked_by`, `revoked_reason`) kan **inte** ändras via direkt SQL `UPDATE`.
   - Om något av dessa fält ändras kontrollerar triggern att `current_setting('app.hot_work_rpc_active', true) = 'true'`. Om anropet inte kommer från en auktoriserad atomisk RPC-funktion kastas undantag med felkod `42501` (`Direkt UPDATE av tillståndsstatus, efterbevakningsdata eller återkallelse är inte tillåten. Använd de atomiska RPC-funktionerna`).
   - Även inom RPC-funktionerna skrivs `now()` och `auth.uid()` över av databasservern och kan inte förfalskas av klienten.

### B. Brandvaktens identitet och behörighetsmodell
1. **Intern brandvakt (`fire_watch_user_id` kopplad till systemanvändare):**
   - När en kollega i företaget utses till brandvakt knyts deras `users.id` till `fire_watch_user_id`.
   - I `complete_hot_work_fire_watch_atomic`: Endast den utsedda brandvakten (`auth.uid() = fire_watch_user_id`) eller en arbetsledare/admin (`is_manager()`) har behörighet att signera och slutföra efterbevakningen. En annan svetsare i samma företag nekas med felkod `42501`.
2. **Extern brandvakt (`fire_watch_user_id is null`):**
   - Om brandvakten är en extern underentreprenör eller inhyrd vakt saknar denne personligt systemkonto i Supabase Auth.
   - För att förhindra falska identitetsverifieringar och säkerställa juridisk spårbarhet kräver systemet att en behörig arbetsledare eller admin (`is_manager()`) formellt attesterar och signerar efterbevakningen på plats på uppdrag av den externa brandvakten. Vanliga svetsare nekas att stänga tillståndet.

### C. Atomiska databasoperationer (PostgreSQL RPC)
1. `create_hot_work_permit_atomic`: Skapar tillstånd och tillståndsansvarigs signatur i samma transaktion. Om signaturen misslyckas rullas hela tillståndet tillbaka.
2. `start_hot_work_fire_watch_atomic`: Låser tillståndsraden (`FOR UPDATE`), verifierar behörighet (utsedd brandvakt, utfärdare eller arbetsledare), sätter transaktionsflaggan `app.hot_work_rpc_active` och registrerar `work_ended_at = now()` med databasens auktoritativa tid.
3. `complete_hot_work_fire_watch_atomic`: Låser raden (`FOR UPDATE`), verifierar brandvaktens identitet, kontrollerar att föreskriven efterbevakningstid (`post_watch_minutes`) har passerat enligt databasservern, sparar efterbevakningssignaturen oföränderligt och uppdaterar status till `completed`.
4. `revoke_hot_work_permit_atomic`: Låter endast behörig arbetsledare/admin återkalla ett aktivt tillstånd med obligatorisk orsak.

### D. Strikt fältlåsning och signaturintegritet
- Kritiska fält på `hot_work_permits` är låsta efter utfärdande via `hot_work_permit_guard()`.
- `signatures` har unikt index på `signature_image_url` (`signatures_unique_image_idx`) och triggern `signatures_immutable` som förbjuder ändring eller flytt av signaturer.

### E. Härdade `SECURITY DEFINER`-funktioner och privilegier
- Samtliga `SECURITY DEFINER`-funktioner använder `set search_path = public, pg_temp`.
- `assert_same_company` verifierar att `p_company = auth_company_id()` vid klientanrop så att användare inte kan sondera andra företags ID:n.
- `REVOKE EXECUTE ... FROM public, anon` på alla RPC-funktioner och databastriggers. `GRANT EXECUTE ... TO authenticated, service_role`.

### F. Certifikatverifiering
- Skiljer strikt mellan `manual_check`, `external_verified` och `unverified`.
- Klientinput kan aldrig markera ett certifikat som `external_verified`.

---

## 2. Automatiserad verifiering och testresultat

1. **PostgreSQL RLS & Trigger Smoke Tests (`supabase/tests/rls_smoke.sql`):**
   - Kördes mot PostgreSQL-motor (PGlite WASM) med full migrering (`20261024000000_init.sql`, `20261025000000_form_settings.sql`, `20261026000000_hot_work_permits.sql`).
   - Verifierade att:
     - Svetsare nekas direkt UPDATE på `hot_work_permits` (RLS skyddar).
     - Arbetsledare nekas direkt UPDATE av `status`, `work_ended_at`, `post_watch_completed_at`, `revoked_at` (databastrigger skyddar mot RPC-bypass).
     - Arbetsledare tillåts uppdatera tillåtna metadata (`notes`).
     - Utsedd intern brandvakt (`svetsare A4`) kan slutföra och signera efterbevakning.
     - Annan svetsare (`svetsare A3`) i samma företag nekas att slutföra efterbevakning tilldelad A4 (felkod `42501`).
     - Svetsare nekas att slutföra efterbevakning för extern brandvakt utan arbetsledarattest (felkod `42501`).
     - Arbetsledare kan attestera och slutföra extern brandvakts efterbevakning.
     - Cross-tenant isolering (Företag B ser inte Företag A:s tillstånd).
     - Signaturer är oföränderliga.
   - **Resultat:** `Checkpoint: ALLA KONTROLLER OK`.

2. **TypeScript & Vitest enhetstester (`tests/*.test.ts*`):**
   - 5 testfiler, 49 tester passerade utan anmärkning (inklusive `canUserCompleteFireWatch`, certifikatkontroll, PDF-generering, RBAC och form-settings).

3. **Statisk typkontroll (`tsc --noEmit`):**
   - 0 typfel.

4. **Produktionsbygge (`next build`):**
   - Framgångsrikt genererat för samtliga 9 statiska och dynamiska rutter via Next.js Turbopack.

---

## 3. Kvarvarande risker och rekommendationer inför skarp drift

1. **Fysisk närvaro och miljöförutsättningar:**
   - Systemet tillhandahåller kryptografisk spårbarhet och processtöd, men kan inte ersätta tillståndsansvarigs och brandvaktens faktiska fysiska kontroll på plats (t.ex. IR-temperaturmätning, kontroll av dolda bjälklag och brandsläckarberedskap).
2. **Externa underentreprenörer:**
   - Om externa brandvakter inte tilldelas personliga användarkonton i Svetskollen sker verifieringen via arbetsledarens dokumenterade tillsyn och signatur. För organisationer med höga säkerhetskrav rekommenderas att även externa brandvakter bjuds in som temporära användare med rollen `welder`/brandvakt.
3. **Extern API-integration mot Brandskyddsföreningen/ID06:**
   - I dagsläget används dokumenterad manuell kontroll (`manual_check`). När organisationen har tecknat avtal för direkt API-anslutning kan `HOT_WORK_EXTERNAL_VERIFY_ENABLED=true` och `verifyCertificateViaAdapter` aktiveras.
