# Svetskollen

Digital egenkontroll för svets- och legoverkstäder. Verkstadspersonal registrerar material, svetsprotokoll och avvikelser från mobilen. Arbetsledare granskar och signerar. För varje projekt kan en sökbar, signerad PDF tas fram och skickas till slutkunden.

**Stack:** Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Supabase (Postgres, Auth, Storage) · react-pdf · Zod · Vitest

## Roller

| | Svetsare | Arbetsledare | Admin |
|---|:-:|:-:|:-:|
| Registrera material, svets, avvikelse | ✓ | ✓ | ✓ |
| Ändra egen post innan granskning | ✓ | ✓ | ✓ |
| Godkänna poster (med signatur) | | ✓ | ✓ |
| Driva avvikelse som ansvarig, lösa den (med signatur) | ✓ | ✓ | ✓ |
| Stänga avvikelse | | ✓ | ✓ |
| Skapa och ändra projekt | | ✓ | ✓ |
| Skapa och ändra WPS:er (alla läser) | | ✓ | ✓ |
| Exportera PDF | | ✓ | ✓ |
| Läsa audit-logg | | ✓ | ✓ |
| Användare, roller, företagsuppgifter och formulärinställningar, ta bort poster | | | ✓ |

Reglerna gäller i tre lager:

1. **UI:** användaren ser bara de alternativ som är tillåtna.
2. **Server actions:** Zod-validering och kontroll av roll.
3. **Databasen:** RLS och triggers. Lagret gäller även om någon anropar Supabase direkt med sin egen token.

## Kom igång

### 1. Supabase-projekt (EU)

Skapa ett projekt på [supabase.com](https://supabase.com) i regionen **eu-north-1 (Stockholm)** eller **eu-central-1 (Frankfurt)**. Då lagras databas, autentisering och filer inom EU. Lägg också appen i en EU-region hos värden, till exempel Vercel `arn1` eller `fra1`.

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

### 3. Installera, seeda och starta

```bash
npm install
npm run seed     # demoföretag, 6 användare, 4 WPS:er, 2 projekt med exempeldata
npm run dev      # http://localhost:3000
```

Seed-skriptet skriver ut demokontona. Alla har lösenordet `Svetskollen-demo-2026`:

| Roll | E-post |
|---|---|
| Admin | anna.admin@demo.example.com, erik.admin@demo.example.com |
| Arbetsledare | sara.arbetsledare@demo.example.com, johan.arbetsledare@demo.example.com |
| Svetsare | mikael.svetsare@demo.example.com, lina.svetsare@demo.example.com |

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
  - `resolved` och `closed` kräver åtgärd, ansvarig och en signatur på posten.
  - `checked_by`, `checked_at` och `resolved_at` fylls i automatiskt.
- **Signaturer går inte att ändra.** `user_id` och `signed_at` sätts från inloggad användare och serverns klocka. IP-adressen lagras bara som saltad hash.
- **Filer:** en privat bucket `attachments` med sökvägar på formen `<company_id>/<project_id>/…`. Lagringspolicyerna ger bara åtkomst till det egna företagets mapp. Kolumnerna `photo_urls`, `logo_url` och `signature_image_url` innehåller sökvägar, och appen skapar signerade länkar som gäller en timme.
- **Formulärinställningar** (`companies.form_settings`, admin under *Inställningar → Formulär*):
  - Valfria fält kan göras obligatoriska per formulär, till exempel bilder på svetsprotokoll eller certifikatnummer på material. Kraven gäller i server actions.
  - Förvalslistor för WPS, svetsmetoder och leverantörer visas som förslag i fälten.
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

## Begränsningar i MVP

- Formulärinställningar omfattar obligatoriska fält och förval, inte helt egna fält.
- Statusval i formulären (resultat, disposition) ingår inte i utkastet.
- En bild som tas bort i formuläret innan posten sparas blir kvar i lagringen.
- Inget offlineläge. Formulären kräver uppkoppling när de sparas.
- Ingen e-post, betalning eller integration mot affärssystem.
- Inloggningsförsök begränsas av Supabase Auth, inte av appen.
