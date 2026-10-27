-- WPS-register, processdata och sträckenergi på svetsprotokoll.
-- Principer:
--   * En WPS tillhör ett företag. Alla läser, arbetsledare/admin skapar och ändrar.
--     WPS:er tas inte bort – de avaktiveras, så att gamla protokoll behåller sin koppling.
--   * Intervall som redan använts i ett svetsprotokoll är låsta. Ändrade krav = ny revision.
--   * Sträckenergin räknas alltid om av databasen; ett värde från klienten sparas aldrig.
--     Formeln speglar lib/heat-input.ts (EN 1011-1).
--   * Alla nya kolumner är valfria (null = ingen kontroll). Befintliga rader rörs inte.

-- ---------------------------------------------------------------------------
-- Tabell
-- ---------------------------------------------------------------------------
create table wps (
  id                    uuid primary key default gen_random_uuid(),
  company_id            uuid not null references companies (id) on delete restrict,
  reference             text not null check (btrim(reference) <> '' and char_length(reference) <= 100),
  welding_method        text not null check (welding_method ~ '^\d{2,3}$'), -- ISO 4063, t.ex. "135"
  base_material_group   text check (char_length(base_material_group) <= 100),
  thickness_min_mm      numeric(5,1) check (thickness_min_mm between 0.5 and 500),
  thickness_max_mm      numeric(5,1) check (thickness_max_mm between 0.5 and 500),
  current_min_a         numeric(5,1) check (current_min_a between 1 and 1000),
  current_max_a         numeric(5,1) check (current_max_a between 1 and 1000),
  voltage_min_v         numeric(4,1) check (voltage_min_v between 1 and 60),
  voltage_max_v         numeric(4,1) check (voltage_max_v between 1 and 60),
  heat_input_min_kj_mm  numeric(5,2) check (heat_input_min_kj_mm between 0.01 and 100),
  heat_input_max_kj_mm  numeric(5,2) check (heat_input_max_kj_mm between 0.01 and 100),
  preheat_min_c         numeric(3,0) check (preheat_min_c between -20 and 600),
  interpass_max_c       numeric(3,0) check (interpass_max_c between -20 and 600),
  notes                 text check (char_length(notes) <= 2000),
  active                boolean not null default true,
  created_by            uuid references users (id) on delete set null default auth.uid(),
  created_at            timestamptz not null default now(),
  unique (company_id, reference),
  unique (id, company_id), -- mål för sammansatt FK från weld_reports
  check (thickness_min_mm     is null or thickness_max_mm     is null or thickness_min_mm     <= thickness_max_mm),
  check (current_min_a        is null or current_max_a        is null or current_min_a        <= current_max_a),
  check (voltage_min_v        is null or voltage_max_v        is null or voltage_min_v        <= voltage_max_v),
  check (heat_input_min_kj_mm is null or heat_input_max_kj_mm is null or heat_input_min_kj_mm <= heat_input_max_kj_mm)
);
create index wps_company_idx on wps (company_id, active, reference);

-- ---------------------------------------------------------------------------
-- Processdata och deformationsdata på svetsprotokoll
-- ---------------------------------------------------------------------------
alter table weld_reports
  add column wps_id             uuid,
  add column current_a          numeric(5,1) check (current_a between 1 and 1000),
  add column voltage_v          numeric(4,1) check (voltage_v between 1 and 60),
  add column weld_length_mm     numeric(7,1) check (weld_length_mm between 1 and 100000),
  add column arc_time_s         numeric(6,1) check (arc_time_s between 1 and 36000),
  add column thickness_mm       numeric(5,1) check (thickness_mm between 0.5 and 500),
  add column preheat_c          numeric(3,0) check (preheat_c between -20 and 600),
  add column interpass_c        numeric(3,0) check (interpass_c between -20 and 600),
  add column heat_input_kj_mm   numeric, -- beräknas av weld_process_guard()
  add column distortion_mm      numeric(6,2) check (distortion_mm between 0 and 1000),
  add column straightening_min  numeric(6,1) check (straightening_min between 0 and 10000),
  add column weld_sequence      text check (char_length(weld_sequence) <= 500),
  add column clamped            boolean,
  -- WPS:en måste tillhöra samma företag som protokollet.
  add constraint weld_reports_wps_fk foreign key (wps_id, company_id) references wps (id, company_id) on delete restrict;
create index weld_reports_wps_idx on weld_reports (wps_id) where wps_id is not null;

-- ---------------------------------------------------------------------------
-- Sträckenergi enligt EN 1011-1: Q [kJ/mm] = k · U · I · t / (L · 1000)
-- ---------------------------------------------------------------------------
create function weld_k_factor(p_method text) returns numeric
language sql immutable set search_path = public, pg_temp as $$
  select case
    when c = '121' then 1.0
    when c in ('111', '114', '131', '135', '136', '138') then 0.8
    when c = '141' or c ~ '^15\d?$' then 0.6
  end
  from (select substring(coalesce(p_method, '') from '^\s*(\d+)') as c) m
$$;

create function weld_heat_input(p_k numeric, p_voltage numeric, p_current numeric, p_arc_time numeric, p_length numeric)
returns numeric language sql immutable set search_path = public, pg_temp as $$
  select case when p_length > 0 then round(p_k * p_voltage * p_current * p_arc_time / (p_length * 1000), 3) end
$$;

-- Fyller wps_reference från vald WPS och räknar om sträckenergin.
create function weld_process_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  v_wps public.wps;
begin
  if new.wps_id is not null then
    select * into v_wps from public.wps where id = new.wps_id;
    if found then
      if not v_wps.active and (tg_op = 'INSERT' or new.wps_id is distinct from old.wps_id) then
        raise exception 'WPS:en är inaktiv' using errcode = '23514';
      end if;
      new.wps_reference := v_wps.reference;
    end if;
    -- Saknas WPS:en (eller tillhör den ett annat företag) nekar den sammansatta FK:n.
  end if;

  new.heat_input_kj_mm := public.weld_heat_input(
    coalesce(public.weld_k_factor(new.welding_method), public.weld_k_factor(v_wps.welding_method)),
    new.voltage_v, new.current_a, new.arc_time_s, new.weld_length_mm);
  return new;
end $$;

-- Namnet sorteras efter weld_reports_company (company_id är satt) och före
-- weld_reports_status (låsningen jämför den omräknade raden mot den gamla).
create trigger weld_reports_process before insert or update on weld_reports
  for each row execute function weld_process_guard();

-- ---------------------------------------------------------------------------
-- Triggers på wps
-- ---------------------------------------------------------------------------

-- company_id från inloggad användare. Service role (seed) behåller angivet värde.
create function set_company_from_user() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null then
    new.company_id := public.auth_company_id();
  end if;
  if new.company_id is null then
    raise exception 'Företaget saknas' using errcode = '23503';
  end if;
  return new;
end $$;

create trigger wps_company before insert or update of company_id on wps
  for each row execute function set_company_from_user();

-- En WPS som används i ett svetsprotokoll får bara ändra anteckningar och aktiv/inaktiv.
create function wps_lock_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  if (new.reference, new.welding_method, new.base_material_group,
      new.thickness_min_mm, new.thickness_max_mm, new.current_min_a, new.current_max_a,
      new.voltage_min_v, new.voltage_max_v, new.heat_input_min_kj_mm, new.heat_input_max_kj_mm,
      new.preheat_min_c, new.interpass_max_c)
     is distinct from
     (old.reference, old.welding_method, old.base_material_group,
      old.thickness_min_mm, old.thickness_max_mm, old.current_min_a, old.current_max_a,
      old.voltage_min_v, old.voltage_max_v, old.heat_input_min_kj_mm, old.heat_input_max_kj_mm,
      old.preheat_min_c, old.interpass_max_c)
     and exists (select 1 from public.weld_reports where wps_id = old.id) then
    raise exception 'WPS:en används i svetsprotokoll – skapa en ny revision' using errcode = '23514';
  end if;
  return new;
end $$;

create trigger wps_lock before update on wps for each row execute function wps_lock_guard();

create trigger audit after insert or update or delete on wps for each row execute function write_audit_log();

-- ---------------------------------------------------------------------------
-- Row Level Security: alla i företaget läser, arbetsledare/admin skapar och ändrar.
-- Ingen delete-policy – avaktivera i stället.
-- ---------------------------------------------------------------------------
alter table wps enable row level security;

create policy wps_select on wps for select to authenticated
  using (company_id = (select auth_company_id()));
create policy wps_insert on wps for insert to authenticated
  with check (company_id = (select auth_company_id()) and (select is_manager()) and created_by = (select auth.uid()));
create policy wps_update on wps for update to authenticated
  using (company_id = (select auth_company_id()) and (select is_manager()))
  with check (company_id = (select auth_company_id()));
