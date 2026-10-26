-- Svetskollen – låsning av granskade och signerade poster, signaturer bara via RPC
-- och avaktivering av användare.
-- Principer:
--   * En signatur skapas bara i samma transaktion som statusbytet den intygar.
--     Klienter får inte skriva i signatures direkt; RPC-funktionerna nedan gör det.
--   * Godkännande av material/svets och lösning/stängning av avvikelse kräver en
--     signatur av inloggad användare i samma transaktion (signed_at = now()).
--   * Innehållet i en post låses när den lämnat pending (material/svets) eller open
--     (avvikelse). Godkända material/svets och stängda avvikelser är helt låsta.
--   * Service role (auth.uid() är null, t.ex. seed) omfattas inte av låsningen.

-- ---------------------------------------------------------------------------
-- 1. Avaktiverade användare tappar all åtkomst direkt
-- ---------------------------------------------------------------------------
alter table users add column if not exists deactivated_at timestamptz;

create or replace function auth_company_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select company_id from public.users where id = auth.uid() and deactivated_at is null
$$;

create or replace function auth_role() returns user_role
language sql stable security definer set search_path = public, pg_temp as $$
  select role from public.users where id = auth.uid() and deactivated_at is null
$$;

-- Ingen kan ändra sin egen roll eller avaktivera sig själv, och företag byts aldrig.
create or replace function users_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.id is distinct from old.id or new.company_id is distinct from old.company_id then
    raise exception 'Användarens id och företag kan inte ändras' using errcode = '42501';
  end if;
  if old.id = auth.uid() and (new.role is distinct from old.role or new.deactivated_at is distinct from old.deactivated_at) then
    raise exception 'Du kan inte ändra din egen roll eller avaktivera dig själv' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists users_guard on users;
create trigger users_guard before update on users for each row execute function users_guard();

-- ---------------------------------------------------------------------------
-- 2. Hjälpfunktioner
-- ---------------------------------------------------------------------------

-- Har inloggad användare signerat posten i den pågående transaktionen?
create or replace function signed_in_this_transaction(p_type signature_record_type, p_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.signatures
     where record_type = p_type and record_id = p_id and user_id = auth.uid() and signed_at = now()
  )
$$;

-- Plockar ut angivna nycklar ur en rad, för att jämföra låsta fält.
create or replace function pick(p_row jsonb, p_keys text[]) returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(k, p_row -> k), '{}') from unnest(p_keys) k
$$;

-- ---------------------------------------------------------------------------
-- 3. Signaturer: bara via RPC, rätt sökväg, aldrig på låsta poster
-- ---------------------------------------------------------------------------
drop policy if exists signatures_insert on signatures;

create or replace function signature_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  v_company uuid;
  v_status  text;
begin
  if coalesce(btrim(new.signature_image_url), '') = ''
     or position('..' in new.signature_image_url) > 0
     or position('/signatures/' in new.signature_image_url) = 0 then
    raise exception 'Ogiltig sökväg för signaturbild' using errcode = '23514';
  end if;

  new.user_id   := coalesce(auth.uid(), new.user_id);
  new.signed_at := case when auth.uid() is null then coalesce(new.signed_at, now()) else now() end;

  case new.record_type
    when 'material'    then select company_id, status::text into v_company, v_status from public.materials        where id = new.record_id;
    when 'weld_report' then select company_id, status::text into v_company, v_status from public.weld_reports     where id = new.record_id;
    when 'deviation'   then select company_id, status::text into v_company, v_status from public.deviations       where id = new.record_id;
    when 'hot_work'    then select company_id, status::text into v_company, v_status from public.hot_work_permits where id = new.record_id;
  end case;

  if v_company is null then
    raise exception 'Posten som signeras finns inte' using errcode = '23503';
  end if;

  if auth.uid() is not null then
    if v_company is distinct from public.auth_company_id() then
      raise exception 'Du kan inte signera en post i ett annat företag' using errcode = '42501';
    end if;
    -- <company_id>/signatures/<fil>
    if split_part(new.signature_image_url, '/', 1) <> v_company::text
       or split_part(new.signature_image_url, '/', 2) <> 'signatures'
       or split_part(new.signature_image_url, '/', 3) = ''
       or split_part(new.signature_image_url, '/', 4) <> '' then
      raise exception 'Signaturbilden ligger inte i företagets mapp' using errcode = '23514';
    end if;
    if v_status in ('approved', 'closed', 'completed', 'revoked') then
      raise exception 'Posten är låst och kan inte signeras' using errcode = '23514';
    end if;
  end if;

  new.company_id := v_company;
  return new;
end $$;

-- Heta arbeten skapar signaturer i sina RPC:er och behöver därför skriva förbi RLS.
-- Funktionerna kontrollerar själva inloggning, företag och behörighet.
alter function create_hot_work_permit_atomic(
  uuid, text, text, text, timestamptz, timestamptz, text, text, date, hot_work_cert_source,
  text, text, date, hot_work_cert_source, text, text, integer, jsonb, text, text, text, uuid
) security definer;
alter function complete_hot_work_fire_watch_atomic(uuid, text, text, text) security definer;

-- ---------------------------------------------------------------------------
-- 4. Material och svetsprotokoll
-- ---------------------------------------------------------------------------
create or replace function inspection_status_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  v_type signature_record_type := case tg_table_name when 'materials' then 'material' else 'weld_report' end;
  v_free text[] := array['status', 'notes', 'checked_by', 'checked_at'];
begin
  if tg_table_name = 'weld_reports' then
    perform public.assert_same_company(new.welder_id, new.company_id);
  end if;

  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if new.status::text not in ('pending', 'deviation') then
        raise exception 'En ny post kan inte godkännas direkt. Spara den och granska den med signatur' using errcode = '42501';
      end if;
    else
      if new.id <> old.id or new.created_by is distinct from old.created_by
         or new.created_at <> old.created_at or new.project_id <> old.project_id then
        raise exception 'Postens ursprung kan inte ändras' using errcode = '42501';
      end if;
      if old.status::text = 'approved' then
        raise exception 'Godkänd post är låst och kan inte ändras' using errcode = '42501';
      end if;
      if old.status::text <> 'pending' and (to_jsonb(new) - v_free) is distinct from (to_jsonb(old) - v_free) then
        raise exception 'Granskad post är låst. Bara status och kommentar kan ändras' using errcode = '42501';
      end if;
      if new.status::text = 'approved' and old.status is distinct from new.status then
        if not public.is_manager() then
          raise exception 'Endast arbetsledare eller admin kan godkänna' using errcode = '42501';
        end if;
        if not public.signed_in_this_transaction(v_type, new.id) then
          raise exception 'Godkännande kräver din signatur' using errcode = '23514';
        end if;
      end if;
    end if;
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

-- ---------------------------------------------------------------------------
-- 5. Avvikelser
-- ---------------------------------------------------------------------------
create or replace function deviation_status_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  v_content text[] := array['type', 'description', 'disposition', 'material_id', 'weld_report_id', 'photo_urls'];
begin
  perform public.assert_same_company(new.responsible_user_id, new.company_id);

  if tg_op = 'INSERT' then
    if new.status <> 'open' then
      raise exception 'En ny avvikelse måste ha status open' using errcode = '23514';
    end if;
    new.resolved_at := null;
    return new;
  end if;

  if auth.uid() is not null then
    if new.id <> old.id or new.created_by is distinct from old.created_by
       or new.created_at <> old.created_at or new.project_id <> old.project_id then
      raise exception 'Avvikelsens ursprung kan inte ändras' using errcode = '42501';
    end if;
    if old.status = 'closed' then
      raise exception 'Stängd avvikelse är låst och kan inte ändras' using errcode = '42501';
    end if;
    if old.status = 'resolved'
       and (to_jsonb(new) - array['status', 'resolved_at']) is distinct from (to_jsonb(old) - array['status', 'resolved_at']) then
      raise exception 'Löst avvikelse är låst. Den kan bara stängas' using errcode = '42501';
    end if;
    if old.status <> 'open' and public.pick(to_jsonb(new), v_content) is distinct from public.pick(to_jsonb(old), v_content) then
      raise exception 'Typ, beskrivning, disposition, koppling och bilder låses när avvikelsen börjar hanteras' using errcode = '42501';
    end if;
  end if;

  if new.status = old.status then
    new.resolved_at := old.resolved_at;
    return new;
  end if;

  if new.status < old.status then
    raise exception 'Status kan inte gå bakåt (% → %)', old.status, new.status using errcode = '23514';
  end if;

  if new.status = 'closed' and auth.uid() is not null and not public.is_manager() then
    raise exception 'Endast arbetsledare eller admin kan stänga avvikelser' using errcode = '42501';
  end if;

  if new.status in ('resolved', 'closed') then
    if coalesce(btrim(new.action), '') = '' or new.responsible_user_id is null then
      raise exception 'Åtgärd och ansvarig krävs för att lösa avvikelsen' using errcode = '23514';
    end if;
    if auth.uid() is not null then
      if not public.signed_in_this_transaction('deviation', new.id) then
        raise exception 'Din signatur krävs för att lösa eller stänga avvikelsen' using errcode = '23514';
      end if;
    elsif not exists (select 1 from public.signatures where record_type = 'deviation' and record_id = new.id) then
      raise exception 'Signatur krävs för att lösa avvikelsen' using errcode = '23514';
    end if;
    new.resolved_at := coalesce(old.resolved_at, now());
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 6. RPC: granskning och statusbyte med signatur i en transaktion
-- ---------------------------------------------------------------------------

-- Arbetsledarens granskning av material eller svetsprotokoll.
create or replace function review_inspection_atomic(
  p_record_type         signature_record_type,
  p_record_id           uuid,
  p_status              text,
  p_notes               text default null,
  p_signature_image_url text default null,
  p_ip_hash             text default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid;
  v_status  text;
  v_notes   text;
  v_sign    boolean := coalesce(btrim(p_signature_image_url), '') <> '';
begin
  if auth.uid() is null or not public.is_manager() then
    raise exception 'Endast arbetsledare eller admin kan granska' using errcode = '42501';
  end if;

  if p_record_type = 'material' then
    if p_status not in ('approved', 'deviation') then
      raise exception 'Ogiltigt beslut för material' using errcode = '23514';
    end if;
    select company_id, status::text, notes into v_company, v_status, v_notes
      from public.materials where id = p_record_id for update;
  elsif p_record_type = 'weld_report' then
    if p_status not in ('approved', 'rework', 'deviation') then
      raise exception 'Ogiltigt beslut för svetsprotokoll' using errcode = '23514';
    end if;
    select company_id, status::text, notes into v_company, v_status, v_notes
      from public.weld_reports where id = p_record_id for update;
  else
    raise exception 'Fel typ av post' using errcode = '23514';
  end if;

  if v_company is null or v_company is distinct from public.auth_company_id() then
    raise exception 'Posten hittades inte' using errcode = '42501';
  end if;
  if v_status = 'approved' then
    raise exception 'Posten är redan godkänd' using errcode = '23514';
  end if;
  if p_status = 'approved' and not v_sign then
    raise exception 'Signera för att godkänna' using errcode = '23514';
  end if;

  if v_sign then
    insert into public.signatures (record_type, record_id, signature_image_url, ip_hash)
    values (p_record_type, p_record_id, p_signature_image_url, p_ip_hash);
  end if;

  if nullif(btrim(coalesce(p_notes, '')), '') is not null then
    v_notes := concat_ws(E'\n', v_notes, btrim(p_notes));
  end if;

  if p_record_type = 'material' then
    update public.materials set status = p_status::material_status, notes = v_notes where id = p_record_id;
  else
    update public.weld_reports set status = p_status::weld_status, notes = v_notes where id = p_record_id;
  end if;
end $$;

-- Statusbyte på avvikelse. Samma behörighet som RLS-policyn deviations_update.
create or replace function update_deviation_status_atomic(
  p_id                  uuid,
  p_status              deviation_status,
  p_action              text default null,
  p_responsible_user_id uuid default null,
  p_signature_image_url text default null,
  p_ip_hash             text default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v      public.deviations%rowtype;
  v_sign boolean := coalesce(btrim(p_signature_image_url), '') <> '';
begin
  if auth.uid() is null then
    raise exception 'Du är inte inloggad' using errcode = '42501';
  end if;

  select * into v from public.deviations where id = p_id for update;
  if not found or v.company_id is distinct from public.auth_company_id() then
    raise exception 'Avvikelsen hittades inte' using errcode = '42501';
  end if;
  if not (public.is_manager()
          or v.responsible_user_id = auth.uid()
          or (v.created_by = auth.uid() and v.status = 'open')) then
    raise exception 'Du saknar behörighet för detta' using errcode = '42501';
  end if;
  if p_status in ('resolved', 'closed') and not v_sign then
    raise exception 'Signatur krävs' using errcode = '23514';
  end if;

  if v_sign then
    insert into public.signatures (record_type, record_id, signature_image_url, ip_hash)
    values ('deviation', p_id, p_signature_image_url, p_ip_hash);
  end if;

  update public.deviations
     set status = p_status,
         action = coalesce(nullif(btrim(coalesce(p_action, '')), ''), v.action),
         responsible_user_id = coalesce(p_responsible_user_id, v.responsible_user_id)
   where id = p_id;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Behörigheter
-- ---------------------------------------------------------------------------
revoke execute on function users_guard()                                      from public, anon, authenticated;
revoke execute on function signed_in_this_transaction(signature_record_type, uuid) from public, anon;
revoke execute on function review_inspection_atomic(signature_record_type, uuid, text, text, text, text) from public, anon;
revoke execute on function update_deviation_status_atomic(uuid, deviation_status, text, uuid, text, text) from public, anon;

grant execute on function signed_in_this_transaction(signature_record_type, uuid) to authenticated, service_role;
grant execute on function review_inspection_atomic(signature_record_type, uuid, text, text, text, text) to authenticated, service_role;
grant execute on function update_deviation_status_atomic(uuid, deviation_status, text, uuid, text, text) to authenticated, service_role;
