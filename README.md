# Svetskollen

Digital egenkontroll för svets- och legoverkstäder. Verkstadspersonal registrerar material, svetsprotokoll och avvikelser från mobilen. Arbetsledare granskar och signerar. För varje projekt kan en sökbar, signerad PDF tas fram och skickas till slutkunden.

**Stack:** Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Supabase (Postgres, Auth, Storage) · react-pdf · Zod · Vitest

## Roller

| | Svetsare | Arbetsledare | Admin |
|---|:-:|:-:|:-:|
| Registrera material, svets, avvikelse | ✓ | ✓ | ✓ |
| Ändra egen post innan granskning (databasen tillåter det, vy saknas än) | ✓ | ✓ | ✓ |
| Godkänna poster (med signatur) | | ✓ | ✓ |
| Driva avvikelse som ansvarig, lösa den (med signatur) | ✓ | ✓ | ✓ |
| Stänga avvikelse | | ✓ | ✓ |
| Skapa och ändra projekt | | ✓ | ✓ |
| Skapa och ändra WPS:er (alla läser) | | ✓ | ✓ |
| Exportera PDF | | ✓ | ✓ |
| Läsa audit-logg | | ✓ | ✓ |
| Utfärda och återkalla tillstånd för heta arbeten (med signatur) | | ✓ | ✓ |
| Starta och signera efterbevakning som utsedd brandvakt | ✓ | ✓ | ✓ |
| Byta eget lösenord | ✓ | ✓ | ✓ |
| Användare, roller, avaktivering, lösenordsåterställning, företagsuppgifter och formulärinställningar | | | ✓ |
| Ta bort ogranskade poster, öppna avvikelser utan signatur och tomma projekt | | | ✓ |

Reglerna gäller i tre lager:

1. **UI:** användaren ser bara de alternativ som är tillåtna.
2. **Server actions:** Zod-validering och kontroll av roll.
3. **Databasen:** RLS och triggers. Lagret gäller även om någon anropar Supabase direkt med sin egen token.

## Kom igång

### 1. Supabase-projekt (EU)

Skapa ett projekt på [supabase.com](https://supabase.com) i regionen **eu-north-1 (Stockholm)** eller **eu-central-1 (Frankfurt)**. Då lagras databas, autentisering och filer inom EU. Appens serverfunktioner körs i Stockholm (`arn1`), vilket styrs av `vercel.json`.

Kör migrationen med något av följande:

```bash
npx supabase link --project-ref <ref>
npx supabase db push
```

…eller klistra in filerna i `supabase/migrations/` i SQL-editorn, i namnordning.

Stäng av självregistrering under *Authentication → Providers → Email → Enable sign ups*. Konton skapas av admin i appen.

### 2. Miljövariabler

```bash
cp .env.example .env.local
```

| Variabel | Beskrivning |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Projektets URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Publik anon-/publishable-nyckel |
| `SUPABASE_SERVICE_ROLE_KEY` | Hemlig. Används bara server-side för att skapa konton och i seed-skriptet |
| `IP_HASH_SECRET` | Slumpsträng som saltar IP-hashen vid signering: `openssl rand -hex 32` |
| `ALLOW_LOCAL_SEED` | `true` bara lokalt/test. Krävs för att seed-skriptet ska köras |
| `SEED_DEMO_PASSWORD` | Lösenord för demokontona, minst 16 tecken. Alternativt `SEED_GENERATE_RANDOM_PASSWORD=true` |
| `HOT_WORK_EXTERNAL_VERIFY_*` | Valfri extern certifikatverifiering för heta arbeten. Lämna avstängd |

### 3. Installera, seeda och starta

```bash
npm install
npm run seed     # demoföretag, 6 användare, 4 WPS:er, 2 projekt med exempeldata
npm run dev      # http://localhost:3000
```

Seed-skriptet vägrar köra i produktion och kräver `ALLOW_LOCAL_SEED=true`. Alla demokonton får lösenordet från `SEED_DEMO_PASSWORD` (eller ett slumpat som skrivs ut):

| Roll | E-post |
|---|---|
| Admin | anna.admin@demo.example.com, erik.admin@demo.example.com |
| Arbetsledare | sara.arbetsledare@demo.example.com, johan.arbetsledare@demo.example.com |
| Svetsare | mikael.svetsare@demo.example.com, lina.svetsare@demo.example.com |

### Ny kund

Nya företag läggs in med ett skript, mot den miljö som `.env.local` pekar på (i produktion: produktionens URL och service role-nyckel):

```bash
npm run create-company -- --company "Smide AB" --org 556677-8899 --name "Anna Admin" --email anna@smide.se
```

Skriptet skapar företaget och dess första admin och skriver ut ett tillfälligt lösenord. Lämna över det personligen. Admin byter lösenordet under *Mitt konto* och lägger själv till sin personal. Går något fel tas allt som hunnit skapas bort igen.

### Lokalt utan molnprojekt

Kräver Docker.

```bash
npx supabase start     # skriver ut lokal URL, anon key och service role key
npx supabase db reset  # kör migrationen
```

## Tester

```bash
npm test          # Vitest: validering, formulärinställningar, behörigheter, sträckenergi, PDF-data och PDF-rendering
npm run lint      # TypeScript-kontroll
```

GitHub Actions (`.github/workflows/ci.yml`) kör samma kontroller plus `next build` på varje PR och push till `main`. Ett andra jobb kör alla migrationer och databastestet mot Postgres 16, med stand-ins för Supabase-schemana `auth` och `storage` i `supabase/tests/ci/`.

Databastestet kontrollerar RLS, statusflöden, signaturer, audit-logg och lagringsisolering mellan två företag. Det körs i en transaktion som rullas tillbaka, så ingen data blir kvar:

```bash
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/tests/rls_smoke.sql
```

Kör det mot en lokal eller tom databas. Det avbryts med `KONTROLL MISSLYCKADES: …` om en regel inte håller.

## Arkitektur

```
app/
  (app)/…            inloggade sidor: dashboard, projects, archive, settings/users
  actions/           server actions – alla skrivningar
  login/
  …/pdf/download/    route handler som renderar PDF:en
components/          UI, formulär, bildinmatning, signaturyta
lib/
  validation.ts      Zod-scheman (delas av klient och server)
  permissions.ts     rollregler (speglar databasen)
  pdf-data.ts        ren funktion: projektdata → PDF-innehåll
  heat-input.ts      sträckenergi (EN 1011-1) och kontroll mot WPS
  pdf/               react-pdf-dokumentet
proxy.ts             sessionsförnyelse och inloggningskrav (Next 16:s ersättare för middleware)
supabase/
  migrations/        schema, RLS, triggers, lagringspolicyer
  tests/             databastest
scripts/seed.ts
```

### Designbeslut

- **`company_id` på alla poster:** databasen fyller i det från projektet, så RLS-policyerna blir enkla jämförelser utan joins.
- **Audit-logg i databasen:** triggers loggar varje insert, update och delete. Vid uppdatering sparas bara ändrade fält. Appen kan alltså inte glömma att logga, och klienter kan inte skriva i loggen.
- **Statusregler i triggers:**
  - Bara arbetsledare eller admin kan godkänna en post.
  - En avvikelse går bara framåt: open → in_progress → resolved → closed.
  - `resolved` och `closed` kräver åtgärd och ansvarig.
  - `checked_by`, `checked_at` och `resolved_at` fylls i automatiskt.
- **Signerat är låst** (`20261027000000_record_locking.sql`):
  - Godkännande av material och svets, och lösning eller stängning av avvikelse, kräver en signatur av den inloggade användaren i samma transaktion som statusbytet. Det sker i RPC-funktionerna `review_inspection_atomic` och `update_deviation_status_atomic`.
  - Klienter kan inte skriva signaturer direkt. Signaturbilden måste ligga i `<company_id>/signatures/`, och en låst post kan inte signeras.
  - Material och svets: innehållet låses när posten granskats, och en godkänd post kan inte ändras alls.
  - Avvikelser: typ, beskrivning, disposition, koppling och bilder låses när hanteringen börjar. En löst avvikelse kan bara stängas, och en stängd är helt låst.
  - `created_by`, `created_at` och projektet kan aldrig ändras.
- **Inget låst kan tas bort** (`20261028000000_delete_locking.sql`): granskade eller signerade poster, avvikelser som börjat hanteras och poster med kopplad avvikelse går inte att ta bort. Det gäller också när ett projekt tas bort, eftersom borttaget når posterna. Tillstånd för heta arbeten tas aldrig bort, de återkallas. Användare avaktiveras i stället för att tas bort, och i lagringen kan bara logotyper tas bort. Service role omfattas inte, till exempel vid radering enligt GDPR.
- **Signaturer går inte att ändra.** `user_id` och `signed_at` sätts från inloggad användare och serverns klocka. IP-adressen lagras bara som saltad hash, och i produktion vägrar appen signera om `IP_HASH_SECRET` saknas.
- **Avaktiverade användare** (`users.deactivated_at`) förlorar all åtkomst direkt, eftersom RLS-funktionerna inte längre ger dem något företag. Inloggningen spärras dessutom i Supabase Auth. Ingen kan ändra sin egen roll eller avaktivera sig själv.
- **Filer:** en privat bucket `attachments` med sökvägar på formen `<company_id>/<project_id>/…`. Lagringspolicyerna ger bara åtkomst till det egna företagets mapp. Kolumnerna `photo_urls`, `logo_url` och `signature_image_url` innehåller sökvägar, och appen skapar signerade länkar som gäller en timme.
- **Formulärinställningar** (`companies.form_settings`, admin under *Inställningar → Formulär*):
  - Valfria fält kan göras obligatoriska per formulär, till exempel bilder på svetsprotokoll eller certifikatnummer på material. Kraven gäller i server actions.
  - Förvalslistor för WPS, svetsmetoder och leverantörer visas som förslag i fälten.
- **Heta arbeten** (`hot_work_permits`): tillståndet låses när det utfärdas. Status, efterbevakning och återkallelse ändras bara via RPC-funktionerna `*_hot_work_*_atomic`, som sparar signatur och statusbyte i samma transaktion och använder databasens klocka. Efterbevakningen kan inte slutföras innan föreskriven tid (standard 60 min) har gått. Se `HOT-WORK-SECURITY-NOTES.md` och `PRODUCTION-READINESS-CHECKLIST.md`.
- **Utkast:** textfälten i formulären sparas lokalt i webbläsaren medan man skriver och återställs om sidan laddas om. De rensas när posten sparas och tas bort efter 7 dagar. Bilder och signatur sparas inte i utkastet.
- **Bilder** komprimeras i webbläsaren till max 1600 px och JPEG-kvalitet 0,8 innan de laddas upp direkt till Storage.
- **PDF:** byggs med `@react-pdf/renderer` på servern, utan Chromium, så det fungerar även serverless. Texten är sökbar. Varje export anropar `register_pdf_export()`, som kontrollerar behörigheten, loggar exporten och returnerar PDF:ens unika dokument-ID. ID:t står på varje sida och kan spåras i `audit_log`.

## WPS-register och sträckenergi

Arbetsledare och admin lägger upp företagets WPS:er under *Inställningar → WPS-register*: svetsmetod (ISO 4063), materialgrupp och tillåtna intervall för godstjocklek, ström, spänning, sträckenergi, förvärmning och interpasstemperatur. Ett tomt intervall kontrolleras inte. Alla i företaget kan läsa registret.

- **I svetsprotokollet** väljer svetsaren WPS ur registret. `wps_reference` fylls i från WPS:en. För företag utan register finns fritextfältet kvar. Processdata och deformationsdata ligger i hopfällbara sektioner som är stängda som standard. Fälten är valfria, men företaget kan göra dem obligatoriska under *Formulär*.
- **Sträckenergi** enligt EN 1011-1: Q [kJ/mm] = k · U · I · t / (L · 1000), där t är båglängdstiden i sekunder och L är svetslängden i mm. Svetsaren anger längd och tid, inte hastighet.

  | Metod (ISO 4063) | k |
  |---|---|
  | 121 | 1,0 |
  | 111, 114, 131, 135, 136, 138 | 0,8 |
  | 141, 15 | 0,6 |

  Okänd metod ger ingen beräkning. Värdet visas live i formuläret. Server action räknar det på nytt, och databasen räknar det en gång till i en trigger, så ett värde från klienten sparas aldrig.
- **Kontroll mot WPS** (`checkAgainstWps`):
  - Gränserna är inkluderande. Utanför WPS:en visas en varning direkt i formuläret, men sparningen stoppas inte.
  - Efter sparning erbjuds en avvikelse med beskrivningen förifylld.
  - Projektsidan och PDF:en visar processdata och "Inom WPS: Ja/Nej".
- **Tre lager:**
  - UI: bara arbetsledare och admin ser registret.
  - Server actions: Zod och rollkontroll.
  - Databas:
    - RLS, `company_id` från inloggad användare och audit-logg.
    - En sammansatt FK hindrar att en WPS från ett annat företag kopplas.
    - En inaktiv WPS kan inte väljas.
- **Revisioner:** en WPS som används i ett svetsprotokoll har låst referens, metod och låsta intervall. Gamla protokoll byter alltså aldrig bedömning i efterhand. Ändrade krav läggs upp som en ny WPS, och den gamla avaktiveras. WPS:er tas inte bort.
- **Deformationsdata** (deformation, riktningstid, svetsordning, fastspänd) samlas bara in. Ingen logik bygger på den ännu.

## Produktion: app.svetskollen.se

**Databas:** Supabase-projektet `svetskollen` (ref `onbhwalrjehzlunaudiy`, eu-north-1). Migrationerna lades in via Supabase-verktyget, så versionsnumren i `supabase_migrations` är tidsstämplar från körningen och inte filnamnen här. Kör därför nya migrationer på samma sätt, eller ange version vid `supabase migration repair`, i stället för en blind `supabase db push`. För att slippa bekräftelsefrågor kördes `20261026`–`20261028` utan sina `drop … if exists`-rader, som inte gör något i en tom databas, och med två ändringar som har samma effekt:
- `signatures_insert` finns kvar med `with check (false)` i stället för att vara borttagen. Inga direkta signaturer är möjliga i båda fallen.
- `attachments_delete` ändrades med `alter policy` i stället för att skapas om.

Efter körningen jämfördes funktioner, triggers, policyer, tabeller, constraints, enums, index och lagringsbucket mot en lokal databas byggd från filerna. Allt var identiskt utom `signatures_insert` enligt ovan.


Hemsidan och appen är separata. Hemsidan ligger på `svetskollen.se` (eget projekt, inte i det här repot). Appen ligger på `app.svetskollen.se`. Domänen finns hos Loopia och pekar i dag på Loopias parkeringssida. Med Vercel som värd för appen:

1. **Vercel:** importera repot som ett eget projekt och lägg in miljövariablerna från `.env.example`. Sätt `NEXT_PUBLIC_SITE_URL=https://app.svetskollen.se` och ett nytt `IP_HASH_SECRET` (`openssl rand -hex 32`). `ALLOW_LOCAL_SEED` ska inte finnas.
2. **Domän:** lägg till `app.svetskollen.se` under *Settings → Domains*.
3. **DNS hos Loopia** (*Loopia Customer Zone → DNS-editor*): lägg till `CNAME app` med det värde Vercel visar, normalt `cname.vercel-dns.com`. Rotdomänen och `www` lämnas till hemsidan.
4. **Supabase** (*Authentication → URL Configuration*): Site URL `https://app.svetskollen.se`, Redirect URLs `https://app.svetskollen.se/**`.
5. **E-post (senare):** för självservice av lösenord via e-post behövs SMTP under *Authentication → SMTP Settings*, med SPF och DKIM för domänen i Loopias DNS. Tills dess byter admin lösenord i appen.

Gå sedan igenom `PRODUCTION-READINESS-CHECKLIST.md`.

## Begränsningar i MVP

- Formulärinställningar omfattar obligatoriska fält och förval, inte helt egna fält.
- Statusval i formulären (resultat, disposition) ingår inte i utkastet.
- En bild som tas bort i formuläret innan posten sparas blir kvar i lagringen.
- Inget offlineläge. Formulären kräver uppkoppling när de sparas.
- Ingen e-post, betalning eller integration mot affärssystem. Glömt lösenord sköts av admin.
- Det finns ingen vy för att ändra en post innan granskning.
- Lösenordsbyten loggas inte i `audit_log`, bara i Supabase Auth. Avaktivering loggas som vanligt.
- Inloggningsförsök begränsas av Supabase Auth, inte av appen.
