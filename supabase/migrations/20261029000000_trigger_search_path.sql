-- Fast search_path på de triggerfunktioner som saknade det (Supabase-lint 0011).
-- Ändrar inget beteende: funktionerna refererar redan till tabeller i public.
alter function set_company_from_project()   set search_path = public, pg_temp;
alter function signatures_immutable_guard() set search_path = public, pg_temp;
alter function hot_work_permit_guard()      set search_path = public, pg_temp;
