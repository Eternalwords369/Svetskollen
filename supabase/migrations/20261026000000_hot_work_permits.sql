-- Svetskollen – Produktionshärdning av Heta Arbeten, atomiska RPC-transaktioner,
-- efterbevakning med auktoritativ servertid, signaturintegritet och SECURITY DEFINER-skydd.

-- ---------------------------------------------------------------------------
-- 1. Härdning av befintliga SECURITY DEFINER-funktioner (search_path & EXECUTE)
-- ---------------------------------------------------------------------------

create or replace function auth_company_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select company_id from public.users where id = auth.uid()
$$;

create or replace function auth_role() returns user_role
language sql stable security definer set search_path = public, pg_temp as $$
  select role from public.users where id = auth.uid()
$$;

create or replace function is_manager() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.auth_role() in ('admin', 'supervisor'), false)
$$;

create or replace function assert_same_company(p_user uuid, p_company uuid) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null and p_company is distinct from public.auth_company_id() then
    raise exception 'Du saknar behörighet för detta företag' using errcode = '42501';
  end if;
  if p_user is not null and not exists (
    select 1 from public.users where id = p_user and company_id = p_company
  ) then
    raise exception 'Användaren tillhör inte företaget' using errcode = '23503';
  end if;
end $$;

create or replace function write_audit_log() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row  jsonb := to_jsonb(coalesce(new, old));
  v_meta jsonb;
begin
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(n.key, jsonb_build_object('from', o.value, 'to', n.value)), '{}')
      into v_meta
      from jsonb_each(to_jsonb(new)) n
      join jsonb_each(to_jsonb(old)) o using (key)
     where n.value is distinct from o.value;
    if v_meta = '{}' then
      return null;
    end if;
  else
    v_meta := v_row;
  end if;

  insert into public.audit_log (company_id, user_id, action, entity_type, entity_id, metadata)
  values (
    case when tg_table_name = 'companies' then (v_row ->> 'id')::uuid else (v_row ->> 'company_id')::uuid end,
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    (v_row ->> 'id')::uuid,
    v_meta
  );
  return null;
end $$;

create or replace function register_pdf_export(p_project_id uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid;
  v_id      uuid;
begin
  if auth.uid() is null then
    raise exception 'Inloggning krävs för PDF-export' using errcode = '42501';
  end if;
  select company_id into v_company from public.projects where id = p_project_id;
  if v_company is null or v_company is distinct from public.auth_company_id() then
    raise exception 'Projektet finns inte' using errcode = '42501';
  end if;
  if not public.is_manager() then
    raise exception 'Endast arbetsledare eller admin kan exportera PDF' using errcode = '42501';
  end if;

  insert into public.audit_log (company_id, user_id, action, entity_type, entity_id, metadata)
  values (v_company, auth.uid(), 'pdf_export', 'projects', p_project_id, '{}')
  returning id into v_id;

  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Enums och tabell för Heta Arbeten-tillstånd
-- ---------------------------------------------------------------------------

alter type signature_record_type add value if not exists 'hot_work';

do $$ begin
  create type hot_work_permit_status as enum ('active', 'completed', 'revoked');
exception when duplicate_object then null; end $$;

do $$ begin
  create type hot_work_cert_source as enum (
    'manual_id06_portal',
    'manual_sbf_portal',
    'manual_physical_card',
    'external_api'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type hot_work_verification_mode as enum ('unverified', 'manual_check', 'external_verified');
exception when duplicate_object then null; end $$;

create table if not exists hot_work_permits (
  id                          uuid primary key default gen_random_uuid(),
  company_id                  uuid not null references companies (id) on delete restrict,
  project_id                  uuid not null references projects (id) on delete cascade,
  permit_number               text not null check (btrim(permit_number) <> ''),
  workplace_location          text not null check (btrim(workplace_location) <> ''),
  work_method                 text not null check (btrim(work_method) <> ''),
  valid_from                  timestamptz not null,
  valid_until                 timestamptz not null,
  issuer_id                   uuid references users (id) on delete set null default auth.uid(),
  operator_name               text not null check (btrim(operator_name) <> ''),
  operator_cert_id            text not null check (btrim(operator_cert_id) <> ''),
  operator_cert_valid_until   date not null,
  operator_cert_source        hot_work_cert_source not null,
  operator_verification_mode  hot_work_verification_mode not null default 'manual_check',
  operator_cert_verified_by   uuid references users (id) on delete set null default auth.uid(),
  operator_cert_verified_at   timestamptz not null default now(),
  fire_watch_name             text not null check (btrim(fire_watch_name) <> ''),
  fire_watch_cert_id          text not null check (btrim(fire_watch_cert_id) <> ''),
  fire_watch_cert_valid_until date,
  fire_watch_cert_source      hot_work_cert_source not null,
  fire_watch_verification_mode hot_work_verification_mode not null default 'manual_check',
  fire_watch_cert_verified_by uuid references users (id) on delete set null default auth.uid(),
  fire_watch_cert_verified_at timestamptz not null default now(),
  fire_watch_user_id          uuid references users (id) on delete set null,
  extinguisher_spec           text not null check (btrim(extinguisher_spec) <> ''),
  post_watch_regulation       text not null default 'SBF 2023:1 (minst 60 min)' check (btrim(post_watch_regulation) <> ''),
  post_watch_minutes          integer not null default 60 check (post_watch_minutes >= 15 and post_watch_minutes <= 1440),
  work_ended_at               timestamptz,
  post_watch_completed_at     timestamptz,
  post_watch_completed_by     uuid references users (id) on delete set null,
  post_watch_notes            text,
  revoked_at                  timestamptz,
  revoked_by                  uuid references users (id) on delete set null,
  revoked_reason              text,
  checklist                   jsonb not null default '[]'::jsonb,
  status                      hot_work_permit_status not null default 'active',
  notes                       text,
  created_by                  uuid references users (id) on delete set null default auth.uid(),
  created_at                  timestamptz not null default now(),
  check (valid_until > valid_from),
  unique (company_id, permit_number)
);

create index if not exists hot_work_permits_project_idx on hot_work_permits (project_id, created_at desc);
create index if not exists hot_work_permits_company_idx on hot_work_permits (company_id, status, created_at desc);

-- Förhindra att samma signaturbild återanvänds eller kopplas till flera poster.
create unique index if not exists signatures_unique_image_idx on signatures (signature_image_url);

-- ---------------------------------------------------------------------------
-- 3. Signaturintegritet & Företagsisolering på signatures
-- ---------------------------------------------------------------------------

create or replace function signature_guard() returns trigger
language plpgsql as $$
declare
  v_company uuid;
begin
  if coalesce(btrim(new.signature_image_url), '') = ''
     or position('..' in new.signature_image_url) > 0
     or position('/signatures/' in new.signature_image_url) = 0 then
    raise exception 'Ogiltig sökväg för signaturbild' using errcode = '23514';
  end if;

  new.user_id   := coalesce(auth.uid(), new.user_id);
  new.signed_at := case when auth.uid() is null then coalesce(new.signed_at, now()) else now() end;

  v_company := case new.record_type
    when 'material'    then (select company_id from public.materials        where id = new.record_id)
    when 'weld_report' then (select company_id from public.weld_reports     where id = new.record_id)
    when 'deviation'   then (select company_id from public.deviations       where id = new.record_id)
    when 'hot_work'    then (select company_id from public.hot_work_permits where id = new.record_id)
  end;

  if v_company is null then
    raise exception 'Posten som signeras finns inte' using errcode = '23503';
  end if;

  if auth.uid() is not null and v_company is distinct from public.auth_company_id() then
    raise exception 'Du kan inte signera en post i ett annat företag' using errcode = '42501';
  end if;

  new.company_id := v_company;
  return new;
end $$;

create or replace function signatures_immutable_guard() returns trigger
language plpgsql as $$
begin
  raise exception 'Signaturer är oföränderliga och kan inte flyttas eller ändras' using errcode = '23514';
end $$;

drop trigger if exists signatures_immutable on signatures;
create trigger signatures_immutable
  before update on signatures
  for each row execute function signatures_immutable_guard();

-- ---------------------------------------------------------------------------
-- 4. Tillståndsmaskin, fältlåsning och efterbevakningskontroll för Heta Arbeten
-- ---------------------------------------------------------------------------

drop trigger if exists hot_work_permits_company on hot_work_permits;
create trigger hot_work_permits_company
  before insert or update of project_id on hot_work_permits
  for each row execute function set_company_from_project();

create or replace function hot_work_permit_guard() returns trigger
language plpgsql as $$
declare
  v_item jsonb;
begin
  -- Validera SBF-checklistan
  if jsonb_typeof(new.checklist) <> 'array' or jsonb_array_length(new.checklist) < 6 then
    raise exception 'Samtliga obligatoriska säkerhetsregler måste ingå i checklistan' using errcode = '23514';
  end if;

  for v_item in select * from jsonb_array_elements(new.checklist)
  loop
    if coalesce((v_item ->> 'checked')::boolean, false) is not true then
      raise exception 'Alla obligatoriska säkerhetsregler i checklistan måste vara kontrollerade och ikryssade' using errcode = '23514';
    end if;
  end loop;

  -- Validera giltighetstid på certifikat mot tillståndets startdatum
  if new.operator_cert_valid_until < (new.valid_from at time zone 'UTC')::date then
    raise exception 'Hetarbetarens certifikat har löpt ut före tillståndets starttid' using errcode = '23514';
  end if;
  if new.fire_watch_cert_valid_until is not null
     and new.fire_watch_cert_valid_until < (new.valid_from at time zone 'UTC')::date then
    raise exception 'Brandvaktens certifikat har löpt ut före tillståndets starttid' using errcode = '23514';
  end if;

  -- Ingen klientinput får markera ett certifikat som externt verifierat
  if auth.uid() is not null and (new.operator_cert_source = 'external_api' or new.fire_watch_cert_source = 'external_api') then
    raise exception 'Extern certifikatverifiering kräver auktoriserad serverintegration och kan inte sättas av klient' using errcode = '42501';
  end if;
  if new.operator_verification_mode = 'unverified' or new.fire_watch_verification_mode = 'unverified' then
    raise exception 'Tillstånd får inte utfärdas med ej verifierat certifikat' using errcode = '23514';
  end if;

  -- En manuell kontroll får aldrig markeras som external_verified
  new.operator_verification_mode := case
    when new.operator_cert_source = 'external_api' then 'external_verified'::hot_work_verification_mode
    else 'manual_check'::hot_work_verification_mode
  end;
  new.fire_watch_verification_mode := case
    when new.fire_watch_cert_source = 'external_api' then 'external_verified'::hot_work_verification_mode
    else 'manual_check'::hot_work_verification_mode
  end;

  if tg_op = 'INSERT' then
    if auth.uid() is not null and not public.is_manager() then
      raise exception 'Endast arbetsledare eller admin får utfärda Heta Arbeten-tillstånd' using errcode = '42501';
    end if;
    if new.status <> 'active' then
      raise exception 'Nytt Heta Arbeten-tillstånd måste starta med status active' using errcode = '23514';
    end if;
    if auth.uid() is not null then
      new.work_ended_at := null;
    elsif new.work_ended_at is not null and new.work_ended_at > now() then
      raise exception 'Sluttid för arbete kan inte anges i framtiden' using errcode = '23514';
    end if;

    new.issuer_id := coalesce(auth.uid(), new.issuer_id);
    new.operator_cert_verified_by := coalesce(auth.uid(), new.operator_cert_verified_by);
    new.operator_cert_verified_at := case when auth.uid() is null then coalesce(new.operator_cert_verified_at, now()) else now() end;
    new.fire_watch_cert_verified_by := coalesce(auth.uid(), new.fire_watch_cert_verified_by);
    new.fire_watch_cert_verified_at := case when auth.uid() is null then coalesce(new.fire_watch_cert_verified_at, now()) else now() end;
    new.post_watch_completed_at := null;
    new.post_watch_completed_by := null;
    new.revoked_at := null;
    new.revoked_by := null;
    return new;
  end if;

  -- UPDATE: Avslutat eller återkallat tillstånd är helt låst
  if old.status in ('completed', 'revoked') then
    raise exception 'Avslutat eller återkallat tillstånd är låst och kan inte ändras (% -> %)', old.status, new.status using errcode = '23514';
  end if;

  -- UPDATE: Förhindra direkt manipulering av livscykel, efterbevakningsdata eller statusövergångar utanför auktoriserad atomisk RPC
  if (new.status is distinct from old.status
      or new.work_ended_at is distinct from old.work_ended_at
      or new.post_watch_completed_at is distinct from old.post_watch_completed_at
      or new.post_watch_completed_by is distinct from old.post_watch_completed_by
      or new.revoked_at is distinct from old.revoked_at
      or new.revoked_by is distinct from old.revoked_by
      or new.revoked_reason is distinct from old.revoked_reason) then
    if coalesce(current_setting('app.hot_work_rpc_active', true), 'false') <> 'true' then
      raise exception 'Direkt UPDATE av tillståndsstatus, efterbevakningsdata eller återkallelse är inte tillåten. Använd de atomiska RPC-funktionerna.' using errcode = '42501';
    end if;
  end if;

  -- UPDATE: Lås samtliga kritiska tillståndsuppgifter efter utfärdande
  if new.company_id is distinct from old.company_id
     or new.project_id is distinct from old.project_id
     or new.permit_number is distinct from old.permit_number
     or new.workplace_location is distinct from old.workplace_location
     or new.work_method is distinct from old.work_method
     or new.valid_from is distinct from old.valid_from
     or new.valid_until is distinct from old.valid_until
     or new.issuer_id is distinct from old.issuer_id
     or new.operator_name is distinct from old.operator_name
     or new.operator_cert_id is distinct from old.operator_cert_id
     or new.operator_cert_valid_until is distinct from old.operator_cert_valid_until
     or new.operator_cert_source is distinct from old.operator_cert_source
     or new.operator_cert_verified_by is distinct from old.operator_cert_verified_by
     or new.operator_cert_verified_at is distinct from old.operator_cert_verified_at
     or new.fire_watch_name is distinct from old.fire_watch_name
     or new.fire_watch_cert_id is distinct from old.fire_watch_cert_id
     or new.fire_watch_cert_valid_until is distinct from old.fire_watch_cert_valid_until
     or new.fire_watch_cert_source is distinct from old.fire_watch_cert_source
     or new.fire_watch_cert_verified_by is distinct from old.fire_watch_cert_verified_by
     or new.fire_watch_cert_verified_at is distinct from old.fire_watch_cert_verified_at
     or new.fire_watch_user_id is distinct from old.fire_watch_user_id
     or new.extinguisher_spec is distinct from old.extinguisher_spec
     or new.post_watch_regulation is distinct from old.post_watch_regulation
     or new.post_watch_minutes is distinct from old.post_watch_minutes
     or new.checklist is distinct from old.checklist
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Kritiska tillståndsuppgifter är låsta efter utfärdande och kan inte ändras' using errcode = '23514';
  end if;

  -- Hantera work_ended_at (start av efterbevakning): auktoritativ servertid vid klientanrop
  if old.work_ended_at is not null and new.work_ended_at is distinct from old.work_ended_at then
    raise exception 'Starttid för efterbevakning (work_ended_at) är redan registrerad och kan inte ändras' using errcode = '23514';
  end if;
  if old.work_ended_at is null and new.work_ended_at is not null then
    if auth.uid() is not null then
      new.work_ended_at := now();
    elsif new.work_ended_at > now() then
      raise exception 'Starttid för efterbevakning kan inte sättas i framtiden' using errcode = '23514';
    end if;
  end if;

  -- Statusövergång: active -> completed (slutförd efterbevakning)
  if new.status = 'completed' then
    if new.work_ended_at is null then
      raise exception 'Efterbevakningen måste ha en registrerad starttid (work_ended_at) innan den kan slutföras' using errcode = '23514';
    end if;
    if now() < new.work_ended_at + make_interval(mins => new.post_watch_minutes) then
      raise exception 'Efterbevakningstiden (% min) har inte löpt ut ännu enligt serverns tid', new.post_watch_minutes using errcode = '23514';
    end if;
    if not exists (
      select 1
        from public.signatures
       where record_type = 'hot_work'
         and record_id = new.id
         and signed_at >= new.work_ended_at
    ) then
      raise exception 'Giltig signatur för slutförd efterbevakning krävs på tillståndet' using errcode = '23514';
    end if;

    new.post_watch_completed_at := now();
    new.post_watch_completed_by := coalesce(auth.uid(), new.post_watch_completed_by);
    return new;
  end if;

  -- Statusövergång: active -> revoked (återkallelse av tillstånd)
  if new.status = 'revoked' then
    if auth.uid() is not null and not public.is_manager() then
      raise exception 'Endast arbetsledare eller admin får återkalla ett Heta Arbeten-tillstånd' using errcode = '42501';
    end if;
    if coalesce(btrim(new.revoked_reason), '') = '' then
      raise exception 'Orsak till återkallelse måste anges' using errcode = '23514';
    end if;
    new.revoked_at := now();
    new.revoked_by := coalesce(auth.uid(), new.revoked_by);
    return new;
  end if;

  return new;
end $$;

drop trigger if exists hot_work_permits_status on hot_work_permits;
create trigger hot_work_permits_status
  before insert or update on hot_work_permits
  for each row execute function hot_work_permit_guard();

drop trigger if exists audit on hot_work_permits;
create trigger audit
  after insert or update or delete on hot_work_permits
  for each row execute function write_audit_log();

-- ---------------------------------------------------------------------------
-- 5. Atomiska PostgreSQL RPC-funktioner (Tillstånd + Signatur i en transaktion)
-- ---------------------------------------------------------------------------

create or replace function create_hot_work_permit_atomic(
  p_project_id uuid,
  p_permit_number text,
  p_workplace_location text,
  p_work_method text,
  p_valid_from timestamptz,
  p_valid_until timestamptz,
  p_operator_name text,
  p_operator_cert_id text,
  p_operator_cert_valid_until date,
  p_operator_cert_source hot_work_cert_source,
  p_fire_watch_name text,
  p_fire_watch_cert_id text,
  p_fire_watch_cert_valid_until date,
  p_fire_watch_cert_source hot_work_cert_source,
  p_extinguisher_spec text,
  p_post_watch_regulation text,
  p_post_watch_minutes integer,
  p_checklist jsonb,
  p_notes text,
  p_signature_image_url text,
  p_ip_hash text default null,
  p_fire_watch_user_id uuid default null
) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_permit_id uuid;
  v_company_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Du är inte inloggad' using errcode = '42501';
  end if;
  if not public.is_manager() then
    raise exception 'Endast arbetsledare eller admin får utfärda Heta Arbeten-tillstånd' using errcode = '42501';
  end if;
  if coalesce(btrim(p_signature_image_url), '') = '' then
    raise exception 'Signatur krävs för att utfärda Heta Arbeten-tillstånd' using errcode = '23514';
  end if;

  select company_id into v_company_id from public.projects where id = p_project_id;
  if v_company_id is null or v_company_id is distinct from public.auth_company_id() then
    raise exception 'Projektet finns inte eller tillhör inte ditt företag' using errcode = '42501';
  end if;

  if p_fire_watch_user_id is not null then
    perform public.assert_same_company(p_fire_watch_user_id, v_company_id);
  end if;

  insert into public.hot_work_permits (
    project_id,
    permit_number,
    workplace_location,
    work_method,
    valid_from,
    valid_until,
    issuer_id,
    operator_name,
    operator_cert_id,
    operator_cert_valid_until,
    operator_cert_source,
    operator_cert_verified_by,
    operator_cert_verified_at,
    fire_watch_name,
    fire_watch_cert_id,
    fire_watch_cert_valid_until,
    fire_watch_cert_source,
    fire_watch_cert_verified_by,
    fire_watch_cert_verified_at,
    fire_watch_user_id,
    extinguisher_spec,
    post_watch_regulation,
    post_watch_minutes,
    checklist,
    status,
    notes,
    created_by
  ) values (
    p_project_id,
    btrim(p_permit_number),
    btrim(p_workplace_location),
    btrim(p_work_method),
    p_valid_from,
    p_valid_until,
    auth.uid(),
    btrim(p_operator_name),
    upper(btrim(p_operator_cert_id)),
    p_operator_cert_valid_until,
    p_operator_cert_source,
    auth.uid(),
    now(),
    btrim(p_fire_watch_name),
    upper(btrim(p_fire_watch_cert_id)),
    p_fire_watch_cert_valid_until,
    p_fire_watch_cert_source,
    auth.uid(),
    now(),
    p_fire_watch_user_id,
    btrim(p_extinguisher_spec),
    coalesce(nullif(btrim(p_post_watch_regulation), ''), 'SBF 2023:1 (minst 60 min)'),
    p_post_watch_minutes,
    p_checklist,
    'active',
    nullif(btrim(coalesce(p_notes, '')), ''),
    auth.uid()
  )
  returning id into v_permit_id;

  -- Om signaturinsättningen misslyckas rullas hela funktionen (inkl. tillståndet) tillbaka atomiskt.
  insert into public.signatures (
    record_type,
    record_id,
    user_id,
    signed_at,
    signature_image_url,
    ip_hash
  ) values (
    'hot_work',
    v_permit_id,
    auth.uid(),
    now(),
    p_signature_image_url,
    p_ip_hash
  );

  return v_permit_id;
end $$;

create or replace function start_hot_work_fire_watch_atomic(
  p_permit_id uuid
) returns timestamptz
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_permit public.hot_work_permits%rowtype;
  v_now    timestamptz := now();
begin
  if auth.uid() is null then
    raise exception 'Du är inte inloggad' using errcode = '42501';
  end if;

  select * into v_permit
    from public.hot_work_permits
   where id = p_permit_id
     for update;

  if not found or v_permit.company_id is distinct from public.auth_company_id() then
    raise exception 'Tillståndet hittades inte' using errcode = '42501';
  end if;
  if v_permit.status <> 'active' then
    raise exception 'Efterbevakning kan bara startas på ett aktivt tillstånd' using errcode = '23514';
  end if;
  -- Behörighetskontroll för start av efterbevakning:
  -- Utsedd brandvakt, tillståndsansvarig/utfärdare eller arbetsledare/admin får starta.
  if auth.uid() is distinct from v_permit.fire_watch_user_id
     and auth.uid() is distinct from v_permit.issuer_id
     and not public.is_manager() then
    raise exception 'Endast utsedd brandvakt eller arbetsledare kan starta efterbevakningen' using errcode = '42501';
  end if;

  if v_permit.work_ended_at is not null then
    raise exception 'Efterbevakningen har redan startats' using errcode = '23514';
  end if;

  perform set_config('app.hot_work_rpc_active', 'true', true);

  update public.hot_work_permits
     set work_ended_at = v_now
   where id = p_permit_id;

  return v_now;
end $$;

create or replace function complete_hot_work_fire_watch_atomic(
  p_permit_id uuid,
  p_signature_image_url text,
  p_notes text default null,
  p_ip_hash text default null
) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_permit public.hot_work_permits%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Du är inte inloggad' using errcode = '42501';
  end if;
  if coalesce(btrim(p_signature_image_url), '') = '' then
    raise exception 'Signatur krävs för att slutföra efterbevakning' using errcode = '23514';
  end if;

  -- Radlåsning (FOR UPDATE) förhindrar race conditions vid samtidiga anrop.
  select * into v_permit
    from public.hot_work_permits
   where id = p_permit_id
     for update;

  if not found or v_permit.company_id is distinct from public.auth_company_id() then
    raise exception 'Tillståndet hittades inte' using errcode = '42501';
  end if;

  -- Brandvaktens identitet & behörighetskontroll:
  if v_permit.fire_watch_user_id is not null then
    -- Intern brandvakt med systemkonto: endast den utsedda användaren eller arbetsledare/admin får slutföra
    if auth.uid() <> v_permit.fire_watch_user_id and not public.is_manager() then
      raise exception 'Endast den utsedda brandvakten eller en arbetsledare kan slutföra och signera efterbevakningen' using errcode = '42501';
    end if;
  else
    -- Extern brandvakt utan systemkonto: kan inte verifieras via personlig inloggning i systemet.
    -- Måste attesteras och signeras av en behörig arbetsledare eller admin.
    if not public.is_manager() then
      raise exception 'Efterbevakning utförd av extern brandvakt måste attesteras och signeras av en arbetsledare eller admin' using errcode = '42501';
    end if;
  end if;

  if v_permit.status <> 'active' then
    raise exception 'Tillståndet är redan avslutat eller återkallat' using errcode = '23514';
  end if;
  if v_permit.work_ended_at is null then
    raise exception 'Efterbevakningen måste startas (work_ended_at) innan den kan slutföras' using errcode = '23514';
  end if;
  if now() < v_permit.work_ended_at + make_interval(mins => v_permit.post_watch_minutes) then
    raise exception 'Efterbevakningstiden (% min) har inte löpt ut ännu enligt serverns tid', v_permit.post_watch_minutes using errcode = '23514';
  end if;

  insert into public.signatures (
    record_type,
    record_id,
    user_id,
    signed_at,
    signature_image_url,
    ip_hash
  ) values (
    'hot_work',
    p_permit_id,
    auth.uid(),
    now(),
    p_signature_image_url,
    p_ip_hash
  );

  perform set_config('app.hot_work_rpc_active', 'true', true);

  update public.hot_work_permits
     set status = 'completed',
         post_watch_completed_at = now(),
         post_watch_completed_by = auth.uid(),
         post_watch_notes = nullif(btrim(coalesce(p_notes, '')), '')
   where id = p_permit_id;
end $$;

create or replace function revoke_hot_work_permit_atomic(
  p_permit_id uuid,
  p_reason text
) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_permit public.hot_work_permits%rowtype;
begin
  if auth.uid() is null or not public.is_manager() then
    raise exception 'Endast arbetsledare eller admin får återkalla ett Heta Arbeten-tillstånd' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Orsak till återkallelse måste anges' using errcode = '23514';
  end if;

  select * into v_permit
    from public.hot_work_permits
   where id = p_permit_id
     for update;

  if not found or v_permit.company_id is distinct from public.auth_company_id() then
    raise exception 'Tillståndet hittades inte' using errcode = '42501';
  end if;
  if v_permit.status <> 'active' then
    raise exception 'Endast aktiva tillstånd kan återkallas' using errcode = '23514';
  end if;

  perform set_config('app.hot_work_rpc_active', 'true', true);

  update public.hot_work_permits
     set status = 'revoked',
         revoked_reason = btrim(p_reason),
         revoked_at = now(),
         revoked_by = auth.uid()
   where id = p_permit_id;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Row Level Security & Funktionsbehörigheter (REVOKE EXECUTE från anon/public)
-- ---------------------------------------------------------------------------

alter table hot_work_permits enable row level security;

drop policy if exists hot_work_permits_select on hot_work_permits;
create policy hot_work_permits_select on hot_work_permits for select to authenticated
  using (company_id = (select public.auth_company_id()));

drop policy if exists hot_work_permits_insert on hot_work_permits;
create policy hot_work_permits_insert on hot_work_permits for insert to authenticated
  with check (
    company_id = (select public.auth_company_id())
    and created_by = (select auth.uid())
    and (select public.is_manager())
  );

drop policy if exists hot_work_permits_update on hot_work_permits;
create policy hot_work_permits_update on hot_work_permits for update to authenticated
  using (
    company_id = (select public.auth_company_id())
    and (
      (select public.is_manager())
      or coalesce(current_setting('app.hot_work_rpc_active', true), 'false') = 'true'
    )
  )
  with check (
    company_id = (select public.auth_company_id())
    and (
      (select public.is_manager())
      or coalesce(current_setting('app.hot_work_rpc_active', true), 'false') = 'true'
    )
  );

drop policy if exists hot_work_permits_delete on hot_work_permits;
create policy hot_work_permits_delete on hot_work_permits for delete to authenticated
  using (company_id = (select public.auth_company_id()) and (select public.auth_role()) = 'admin');

-- Begränsa EXECUTE på alla SECURITY DEFINER-, trigger- och RPC-funktioner
revoke execute on function auth_company_id()            from public, anon;
revoke execute on function auth_role()                  from public, anon;
revoke execute on function is_manager()                 from public, anon;
revoke execute on function assert_same_company(uuid, uuid) from public, anon;
revoke execute on function register_pdf_export(uuid)    from public, anon;
revoke execute on function write_audit_log()            from public, anon, authenticated;
revoke execute on function set_company_from_project()   from public, anon, authenticated;
revoke execute on function inspection_status_guard()    from public, anon, authenticated;
revoke execute on function deviation_status_guard()     from public, anon, authenticated;
revoke execute on function signature_guard()            from public, anon, authenticated;
revoke execute on function signatures_immutable_guard() from public, anon, authenticated;
revoke execute on function hot_work_permit_guard()      from public, anon, authenticated;
revoke execute on function create_hot_work_permit_atomic(
  uuid, text, text, text, timestamptz, timestamptz, text, text, date, hot_work_cert_source,
  text, text, date, hot_work_cert_source, text, text, integer, jsonb, text, text, text, uuid
) from public, anon;
revoke execute on function start_hot_work_fire_watch_atomic(uuid) from public, anon;
revoke execute on function complete_hot_work_fire_watch_atomic(uuid, text, text, text) from public, anon;
revoke execute on function revoke_hot_work_permit_atomic(uuid, text) from public, anon;

grant execute on function auth_company_id()            to authenticated, service_role;
grant execute on function auth_role()                  to authenticated, service_role;
grant execute on function is_manager()                 to authenticated, service_role;
grant execute on function assert_same_company(uuid, uuid) to authenticated, service_role;
grant execute on function register_pdf_export(uuid)    to authenticated, service_role;
grant execute on function create_hot_work_permit_atomic(
  uuid, text, text, text, timestamptz, timestamptz, text, text, date, hot_work_cert_source,
  text, text, date, hot_work_cert_source, text, text, integer, jsonb, text, text, text, uuid
) to authenticated, service_role;
grant execute on function start_hot_work_fire_watch_atomic(uuid) to authenticated, service_role;
grant execute on function complete_hot_work_fire_watch_atomic(uuid, text, text, text) to authenticated, service_role;
grant execute on function revoke_hot_work_permit_atomic(uuid, text) to authenticated, service_role;
