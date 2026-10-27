# Svetskollen – appen

Digital egenkontroll för svets- och legoverkstäder: materialkontroller, svetsprotokoll, avvikelser och tillstånd för heta arbeten, signerade i mobilen och sammanställda till PDF för beställaren. Spårbarhet enligt EN 1090 och ISO 3834. Kunderna är svenska verkstäder, och all text i appen är på svenska.

README.md beskriver arkitektur, designbeslut och produktion i detalj. Läs den innan du ändrar databasen eller PDF:en. AGENTS.md kommer från Next.js: läs dokumentationen i `node_modules/next/dist/docs/` innan du använder ett Next-API du inte är säker på (Next 16, `proxy.ts` i stället för middleware).

## Grenar och arbetsflöde

- `main` är huvudgrenen. Den deployas till app.svetskollen.se. Grenen `ccr-1249ac53-7tu1lt` är gammal: utgå aldrig från den.
- Gör ändringar i en egen gren från senaste `origin/main` och öppna en PR mot `main`.
- Merga först när CI är grönt och användaren har sagt till.
- Commit-meddelanden och PR-texter skrivs på svenska.

## Kommandon

```bash
npm run dev            # lokalt på localhost:3000 (kräver .env.local och Supabase)
npm run lint           # tsc --noEmit
npm test               # vitest
npm run build          # next build
npm run seed           # demodata, bara lokalt (ALLOW_LOCAL_SEED=true)
npm run create-company -- --company "…" --org "…" --name "…" --email "…"
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/tests/rls_smoke.sql
```

Kör `lint`, `test` och `build` före varje push. Ändrar du `supabase/migrations/` eller `rls_smoke.sql`, kör alla migrationer på en tom databas och sedan databastestet. CI gör samma sak med stand-ins i `supabase/tests/ci/`.

## Regler som inte får brytas

Databasen är den som skyddar data, inte appen. Ändra inte de här reglerna utan att användaren uttryckligen ber om det:

- **RLS per företag.** Varje tabell har `company_id` och policyer via `auth_company_id()` och `auth_role()`. Ett företag får aldrig kunna se ett annat företags data.
- **Signerat är låst.** Godkännande och stängning sker bara via RPC-funktionerna (`review_inspection_atomic`, `update_deviation_status_atomic`, `*_hot_work_*_atomic`), som sparar signatur och statusbyte i samma transaktion. Klienter skriver aldrig direkt i `signatures`.
- **Inget låst tas bort.** Se `record_delete_guard`. Användare avaktiveras i stället för att tas bort, och tillstånd för heta arbeten återkallas.
- **Audit-loggen** skrivs av triggers. Nya tabeller med kunddata ska ha samma trigger.
- **Behörigheter** finns både i `lib/permissions.ts` och i databasen. Ändras den ena ska den andra ändras också.

## Databasmigreringar

- En ny migration får ett nytt, högre datum i filnamnet än den senaste i `supabase/migrations/`. Två filer får aldrig ha samma versionsnummer.
- Produktionsdatabasen (Supabase `onbhwalrjehzlunaudiy`, eu-north-1) fick sina migreringar via Supabase-verktyget. Kör aldrig `supabase db push` blint. Se README, avsnittet Produktion.
- Supabase-verktyget kräver en bekräftelse för `drop` som användaren inte ser. Skriv därför migreringar för produktion utan `drop`. Använd `create or replace`, `alter policy` eller `if not exists`.
- Kör en migration mot produktion bara när användaren har sagt till. Jämför efteråt mot en lokal databas byggd från filerna.

## Hemligheter

- `SUPABASE_SERVICE_ROLE_KEY` och `IP_HASH_SECRET` finns bara i Vercel som Secret. Be aldrig användaren klistra in dem i chatten och skriv aldrig in dem i kod eller filer i repot.
- `.env.local` är bara för lokal utveckling och checkas aldrig in.

## Konventioner för gränssnittet

- Svensk text: du-tilltal, versal bara på första ordet, inga utropstecken. Knappar börjar med verb och säger vad som händer ("Registrera svets", "Spara materialkontroll"), aldrig "OK" eller ett ensamt "Skicka".
- Felmeddelanden säger vad som hände och vad man gör, utan att skylla på användaren: "Fyll i chargenummer." i stället för "Chargenummer är obligatoriskt".
- Valfria fält märks "(valfritt)". Inga asterisker.
- Formulär använder `TextField`, `SelectField` och `TextArea` i `components/forms/fields.tsx`, som validerar när fältet lämnas.
- Klickytor är minst 44 px (`min-h-11`), eftersom appen används med handskar. Högst tre fontvikter (400, 500, 600), aldrig `font-bold`, och ingen text under 12 px.
- Åtgärder som inte går att ångra bekräftas i `ConfirmDialog`, som namnger personen eller posten.
- Kontrollera nya eller ändrade sidor i 375 och 1280 px bredd.

## PDF

- `lib/pdf-data.ts` är en ren funktion från projektdata till innehåll. `lib/pdf/ProjectReport.tsx` ritar dokumentet.
- Sätt inte `lineHeight` på `Page`, eftersom det döljer fasta sidfötter i react-pdf 4.
- Rubriker hålls ihop med första posten, och en post bryts bara över sidor när den har fler än fyra foton.
- Rendera en riktig PDF och titta på sidorna efter varje ändring i layouten.

## Drift

- Vercel-projektet `svetskollen` med serverfunktioner i Stockholm (`arn1` i `vercel.json`). Hemsidan ligger i ett separat repo, `svetskollen-web`.
- En ny pilotkund får ett eget företag och ett admin-konto via `create-company`.
