-- Svetskollen – initialt schema, RLS och lagring.
-- Principer:
--   * Varje rad bär company_id; RLS jämför mot inloggad användares företag.
--   * Barnrader (material, svetsprotokoll, avvikelser) ärver company_id från projektet via trigger.
--   * Rollregler som inte går att uttrycka i RLS (statusflöden, godkännande) ligger i triggers.
--   * Alla skrivningar loggas av databasen själv i audit_log – appen kan inte glömma det.
--   * photo_urls/logo_url/signature_image_url lagrar sökvägar i bucket "attachments",
--     inte publika URL:er. Appen skapar kortlivade signerade URL:er vid visning.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type user_role             as enum ('admin', 'supervisor', 'welder');
create type project_status        as enum ('active', 'completed', 'archived');
create type material_status       as enum ('pending', 'approved', 'deviation');
create type weld_status           as enum ('pending', 'approved', 'rework', 'deviation');
create type deviation_status      as enum ('open', 'in_progress', 'resolved', 'closed');
create type deviation_disposition as enum ('accept', 'repair', 'scrap', 'contact_customer');
create type signature_record_type as enum ('material', 'weld_report', 'deviation');

-- ---------------------------------------------------------------------------
-- Tabeller
-- ---------------------------------------------------------------------------
create table companies (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  org_number  text,
  logo_url    text,
  created_at  timestamptz not null default now()
);

create table users (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null,
  full_name   text not null,
  role        user_role not null default 'welder',
  company_id  uuid not null references companies (id) on delete restrict,
  created_at  timestamptz not null default now()
);
create index users_company_idx on users (company_id);

create table projects (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies (id) on delete restrict,
  project_number  text not null,
  customer_name   text not null,
  title           text not null,
  status          project_status not null default 'active',
  created_by      uuid references users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (company_id, project_number)
);
create index projects_company_status_idx on projects (company_id, status, created_at desc);

create table materials (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references companies (id) on delete restrict,
  project_id          uuid not null references projects (id) on delete cascade,
  supplier            text not null,
  delivery_date       date not null,
  material_type       text not null,
  dimension           text,
  grade               text not null,
  charge_number       text not null,
  certificate_type    text not null check (certificate_type in ('2.1', '2.2', '3.1', '3.2')), -- EN 10204
  certificate_number  text,
  photo_urls          text[] not null check (cardinality(photo_urls) >= 1),
  status              material_status not null default 'pending',
  checked_by          uuid references users (id) on delete set null,
  checked_at          timestamptz,
  notes               text,
  created_by          uuid references users (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  unique (id, project_id) -- mål för sammansatt FK från deviations
);
create index materials_project_idx on materials (project_id, created_at desc);
create index materials_company_idx on materials (company_id, created_at desc);

create table weld_reports (
  id                        uuid primary key default gen_random_uuid(),
  company_id                uuid not null references companies (id) on delete restrict,
  project_id                uuid not null references projects (id) on delete cascade,
  drawing_position          text not null,
  wps_reference             text not null,
  welder_id                 uuid not null references users (id) on delete restrict,
  welder_certificate        text,
  base_material             text,
  filler_material           text,
  welding_method            text not null, -- ISO 4063, t.ex. "135 MAG"
  weld_date                 date not null,
  visual_inspection_result  text not null,
  photo_urls                text[] not null default '{}',
  status                    weld_status not null default 'pending',
  checked_by                uuid references users (id) on delete set null,
  checked_at                timestamptz,
  notes                     text,
  created_by                uuid references users (id) on delete set null default auth.uid(),
  created_at                timestamptz not null default now(),
  unique (id, project_id)
);
create index weld_reports_project_idx on weld_reports (project_id, created_at desc);
create index weld_reports_company_idx on weld_reports (company_id, created_at desc);
create index weld_reports_welder_idx  on weld_reports (welder_id);

create table deviations (
  id                   uuid primary key default gen_random_uuid(),
  company_id           uuid not null references companies (id) on delete restrict,
  project_id           uuid not null references projects (id) on delete cascade,
  material_id          uuid,
  weld_report_id       uuid,
  type                 text not null,
  description          text not null,
  photo_urls           text[] not null default '{}',
  disposition          deviation_disposition not null,
  action               text,
  responsible_user_id  uuid references users (id) on delete set null,
  status               deviation_status not null default 'open',
  resolved_at          timestamptz,
  created_by           uuid references users (id) on delete set null default auth.uid(),
  created_at           timestamptz not null default now(),
  -- Kopplad post måste tillhöra samma projekt.
  foreign key (material_id, project_id)    references materials (id, project_id)    on delete set null (material_id),
  foreign key (weld_report_id, project_id) references weld_reports (id, project_id) on delete set null (weld_report_id)
);
create index deviations_project_idx on deviations (project_id, created_at desc);
create index deviations_open_idx    on deviations (company_id, status) where status in ('open', 'in_progress');

create table signatures (
  id                   uuid primary key default gen_random_uuid(),
  company_id           uuid not null references companies (id) on delete restrict,
  record_type          signature_record_type not null,
  record_id            uuid not null,
  user_id              uuid not null references users (id) on delete restrict default auth.uid(),
  signed_at            timestamptz not null default now(),
  signature_image_url  text not null,
  ip_hash              text
);
create index signatures_record_idx on signatures (record_type, record_id);

create table audit_log (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid,  -- medvetet utan FK: loggen ska överleva borttag
  user_id      uuid,
  action       text not null,
  entity_type  text not null,
  entity_id    uuid,
  metadata     jsonb not null default '{}',
  created_at   timestamptz not null default now()
);
create index audit_log_company_idx on audit_log (company_id, created_at desc);
create index audit_log_entity_idx  on audit_log (entity_type, entity_id);

-- ---------------------------------------------------------------------------
-- Hjälpfunktioner för RLS (security definer för att undvika rekursion på users)
-- ---------------------------------------------------------------------------
create function auth_company_id() returns uuid
language sql stable security definer set search_path = public as $$
  select company_id from users where id = auth.uid()
$$;

create function auth_role() returns user_role
language sql stable security definer set search_path = public as $$
  select role from users where id = auth.uid()
$$;

create function is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth_role() in ('admin', 'supervisor'), false)
$$;

-- ---------------------------------------------------------------------------
-- Triggers: företagstillhörighet och korsreferenser
-- ---------------------------------------------------------------------------

-- Sätter company_id från projektet. Körs som anroparen, så ett projekt i ett
-- annat företag syns inte → company_id blir null → insert nekas.
create function set_company_from_project() returns trigger
language plpgsql as $$
begin
  new.company_id := (select company_id from projects where id = new.project_id);
  if new.company_id is null then
    raise exception 'Projektet finns inte' using errcode = '23503';
  end if;
  return new;
end $$;

create trigger materials_company    before insert or update of project_id on materials    for each row execute function set_company_from_project();
create trigger weld_reports_company before insert or update of project_id on weld_reports for each row execute function set_company_from_project();
create trigger deviations_company   before insert or update of project_id on deviations   for each row execute function set_company_from_project();

-- Användarreferenser måste peka på någon i samma företag.
create function assert_same_company(p_user uuid, p_company uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_user is not null and not exists (select 1 from users where id = p_user and company_id = p_company) then
    raise exception 'Användaren tillhör inte företaget' using errcode = '23503';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Triggers: statusregler
-- ---------------------------------------------------------------------------

-- Material och svetsprotokoll: bara arbetsledare/admin får godkänna.
-- checked_by/checked_at sätts automatiskt när status lämnar pending.
create function inspection_status_guard() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'weld_reports' then
    perform assert_same_company(new.welder_id, new.company_id);
  end if;

  if new.status::text = 'approved'
     and (tg_op = 'INSERT' or old.status is distinct from new.status)
     and auth.uid() is not null and not is_manager() then
    raise exception 'Endast arbetsledare eller admin kan godkänna' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' or old.status is distinct from new.status then
    if new.status::text = 'pending' then
      new.checked_by := null;
      new.checked_at := null;
    else
      new.checked_by := coalesce(auth.uid(), new.checked_by);
      new.checked_at := case when auth.uid() is null then coalesce(new.checked_at, now()) else now() end;
    end if;
  else
    new.checked_by := old.checked_by;
    new.checked_at := old.checked_at;
  end if;
  return new;
end $$;

create trigger materials_status    before insert or update on materials    for each row execute function inspection_status_guard();
create trigger weld_reports_status before insert or update on weld_reports for each row execute function inspection_status_guard();

-- Avvikelser: open → in_progress → resolved → closed, endast framåt.
-- resolved/closed kräver åtgärd, ansvarig och minst en signatur på posten.
create function deviation_status_guard() returns trigger
language plpgsql as $$
begin
  perform assert_same_company(new.responsible_user_id, new.company_id);

  if tg_op = 'INSERT' then
    if new.status <> 'open' then
      raise exception 'En ny avvikelse måste ha status open' using errcode = '23514';
    end if;
    new.resolved_at := null;
    return new;
  end if;

  if new.status = old.status then
    new.resolved_at := old.resolved_at;
    return new;
  end if;

  if new.status < old.status then
    raise exception 'Status kan inte gå bakåt (% → %)', old.status, new.status using errcode = '23514';
  end if;

  if new.status = 'closed' and auth.uid() is not null and not is_manager() then
    raise exception 'Endast arbetsledare eller admin kan stänga avvikelser' using errcode = '42501';
  end if;

  if new.status in ('resolved', 'closed') then
    if coalesce(btrim(new.action), '') = '' or new.responsible_user_id is null then
      raise exception 'Åtgärd och ansvarig krävs för att lösa avvikelsen' using errcode = '23514';
    end if;
    if not exists (select 1 from signatures where record_type = 'deviation' and record_id = new.id) then
      raise exception 'Signatur krävs för att lösa avvikelsen' using errcode = '23514';
    end if;
    new.resolved_at := coalesce(old.resolved_at, now());
  end if;
  return new;
end $$;

create trigger deviations_status before insert or update on deviations for each row execute function deviation_status_guard();

-- Signaturer: signeras alltid av inloggad användare, på en post i det egna företaget.
create function signature_guard() returns trigger
language plpgsql as $$
declare
  v_company uuid;
begin
  -- auth.uid() är null bara för service role (seed); då gäller angivna värden.
  new.user_id   := coalesce(auth.uid(), new.user_id);
  new.signed_at := case when auth.uid() is null then coalesce(new.signed_at, now()) else now() end;
  v_company := case new.record_type
    when 'material'    then (select company_id from materials    where id = new.record_id)
    when 'weld_report' then (select company_id from weld_reports where id = new.record_id)
    when 'deviation'   then (select company_id from deviations   where id = new.record_id)
  end;
  if v_company is null then
    raise exception 'Posten som signeras finns inte' using errcode = '23503';
  end if;
  new.company_id := v_company;
  return new;
end $$;

create trigger signatures_guard before insert on signatures for each row execute function signature_guard();

-- ---------------------------------------------------------------------------
-- Audit log: varje insert/update/delete loggas av databasen
-- ---------------------------------------------------------------------------
create function write_audit_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_row  jsonb := to_jsonb(coalesce(new, old));
  v_meta jsonb;
begin
  if tg_op = 'UPDATE' then
    -- Spara bara ändrade fält.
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

  insert into audit_log (company_id, user_id, action, entity_type, entity_id, metadata)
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

create trigger audit after insert or update or delete on companies    for each row execute function write_audit_log();
create trigger audit after insert or update or delete on users        for each row execute function write_audit_log();
create trigger audit after insert or update or delete on projects     for each row execute function write_audit_log();
create trigger audit after insert or update or delete on materials    for each row execute function write_audit_log();
create trigger audit after insert or update or delete on weld_reports for each row execute function write_audit_log();
create trigger audit after insert or update or delete on deviations   for each row execute function write_audit_log();
create trigger audit after insert                     on signatures   for each row execute function write_audit_log();

-- PDF-export: kontrollerar behörighet och loggar exporten. Returnerat id är
-- PDF:ens unika dokument-ID och kan spåras i audit_log.
create function register_pdf_export(p_project_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_company uuid;
  v_id      uuid;
begin
  select company_id into v_company from projects where id = p_project_id;
  if v_company is null or v_company is distinct from auth_company_id() then
    raise exception 'Projektet finns inte' using errcode = '42501';
  end if;
  if not is_manager() then
    raise exception 'Endast arbetsledare eller admin kan exportera PDF' using errcode = '42501';
  end if;
  insert into audit_log (company_id, user_id, action, entity_type, entity_id, metadata)
  values (v_company, auth.uid(), 'pdf_export', 'projects', p_project_id, '{}')
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table companies    enable row level security;
alter table users        enable row level security;
alter table projects     enable row level security;
alter table materials    enable row level security;
alter table weld_reports enable row level security;
alter table deviations   enable row level security;
alter table signatures   enable row level security;
alter table audit_log    enable row level security;

-- companies
create policy companies_select on companies for select to authenticated
  using (id = (select auth_company_id()));
create policy companies_update on companies for update to authenticated
  using (id = (select auth_company_id()) and (select auth_role()) = 'admin')
  with check (id = (select auth_company_id()));

-- users: alla ser kollegor; endast admin ändrar. Konton skapas server-side
-- med service role (auth.admin.createUser) och berörs då inte av RLS.
create policy users_select on users for select to authenticated
  using (company_id = (select auth_company_id()));
create policy users_admin_write on users for all to authenticated
  using (company_id = (select auth_company_id()) and (select auth_role()) = 'admin')
  with check (company_id = (select auth_company_id()) and (select auth_role()) = 'admin');

-- projects: arbetsledare/admin skapar och ändrar, admin tar bort.
create policy projects_select on projects for select to authenticated
  using (company_id = (select auth_company_id()));
create policy projects_insert on projects for insert to authenticated
  with check (company_id = (select auth_company_id()) and (select is_manager()));
create policy projects_update on projects for update to authenticated
  using (company_id = (select auth_company_id()) and (select is_manager()))
  with check (company_id = (select auth_company_id()));
create policy projects_delete on projects for delete to authenticated
  using (company_id = (select auth_company_id()) and (select auth_role()) = 'admin');

-- materials / weld_reports / deviations: samma mönster.
--   select: hela företaget
--   insert: alla roller (statusregler i trigger)
--   update: arbetsledare/admin alltid; skaparen så länge posten är obehandlad
--   delete: admin
create policy materials_select on materials for select to authenticated
  using (company_id = (select auth_company_id()));
create policy materials_insert on materials for insert to authenticated
  with check (company_id = (select auth_company_id()) and created_by = (select auth.uid()));
create policy materials_update on materials for update to authenticated
  using (company_id = (select auth_company_id())
         and ((select is_manager()) or (created_by = (select auth.uid()) and status = 'pending')))
  with check (company_id = (select auth_company_id()));
create policy materials_delete on materials for delete to authenticated
  using (company_id = (select auth_company_id()) and (select auth_role()) = 'admin');

create policy weld_reports_select on weld_reports for select to authenticated
  using (company_id = (select auth_company_id()));
create policy weld_reports_insert on weld_reports for insert to authenticated
  with check (company_id = (select auth_company_id()) and created_by = (select auth.uid()));
create policy weld_reports_update on weld_reports for update to authenticated
  using (company_id = (select auth_company_id())
         and ((select is_manager()) or (created_by = (select auth.uid()) and status = 'pending')))
  with check (company_id = (select auth_company_id()));
create policy weld_reports_delete on weld_reports for delete to authenticated
  using (company_id = (select auth_company_id()) and (select auth_role()) = 'admin');

-- Avvikelser: även ansvarig person får uppdatera (driva till in_progress/resolved).
create policy deviations_select on deviations for select to authenticated
  using (company_id = (select auth_company_id()));
create policy deviations_insert on deviations for insert to authenticated
  with check (company_id = (select auth_company_id()) and created_by = (select auth.uid()));
create policy deviations_update on deviations for update to authenticated
  using (company_id = (select auth_company_id())
         and ((select is_manager())
              or responsible_user_id = (select auth.uid())
              or (created_by = (select auth.uid()) and status = 'open')))
  with check (company_id = (select auth_company_id()));
create policy deviations_delete on deviations for delete to authenticated
  using (company_id = (select auth_company_id()) and (select auth_role()) = 'admin');

-- signatures: oföränderliga – bara select och insert.
create policy signatures_select on signatures for select to authenticated
  using (company_id = (select auth_company_id()));
create policy signatures_insert on signatures for insert to authenticated
  with check (company_id = (select auth_company_id()) and user_id = (select auth.uid()));

-- audit_log: läses av arbetsledare/admin, skrivs endast av triggers.
create policy audit_log_select on audit_log for select to authenticated
  using (company_id = (select auth_company_id()) and (select is_manager()));

-- Funktioner som inte ska anropas direkt av klienter.
revoke execute on function write_audit_log()             from public, anon, authenticated;
revoke execute on function assert_same_company(uuid, uuid) from public, anon;
revoke execute on function register_pdf_export(uuid)     from public, anon;

-- ---------------------------------------------------------------------------
-- Storage: privat bucket, sökväg "<company_id>/..." styr åtkomst
--   <company_id>/logo/<fil>
--   <company_id>/<project_id>/<uuid>.jpg
--   <company_id>/signatures/<uuid>.png
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy attachments_select on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth_company_id())::text);
create policy attachments_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth_company_id())::text);
-- Ingen update; bara admin får ta bort (t.ex. byta logotyp).
create policy attachments_delete on storage.objects for delete to authenticated
  using (bucket_id = 'attachments'
         and (storage.foldername(name))[1] = (select auth_company_id())::text
         and (select auth_role()) = 'admin');
