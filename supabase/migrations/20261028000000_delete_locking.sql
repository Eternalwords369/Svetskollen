-- Svetskollen – det som är granskat eller signerat går inte heller att ta bort.
-- Principer:
--   * Material och svets kan bara tas bort medan de är ogranskade, och avvikelser
--     medan de är öppna. Ingen post med signatur kan tas bort.
--   * Tillstånd för heta arbeten signeras när de utfärdas och tas aldrig bort.
--     De återkallas i stället.
--   * Spärren gäller även när ett projekt tas bort, eftersom borttaget kaskadar
--     till posterna och triggern körs för varje rad.
--   * Användare tas aldrig bort, eftersom posterna pekar på dem. De avaktiveras.
--   * Filer i lagringen kan bara tas bort i logotypmappen.
--   * Service role (auth.uid() är null) omfattas inte, t.ex. för radering enligt GDPR.

create or replace function record_delete_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  v_type signature_record_type := case tg_table_name
    when 'materials'        then 'material'
    when 'weld_reports'     then 'weld_report'
    when 'deviations'       then 'deviation'
    when 'hot_work_permits' then 'hot_work'
  end;
begin
  if auth.uid() is null then
    return old;
  end if;

  if tg_table_name = 'hot_work_permits' then
    raise exception 'Tillstånd för heta arbeten kan inte tas bort. Återkalla tillståndet i stället.' using errcode = '42501';
  end if;
  if exists (select 1 from public.signatures where record_type = v_type and record_id = old.id) then
    raise exception 'Signerade poster kan inte tas bort' using errcode = '42501';
  end if;
  if tg_table_name in ('materials', 'weld_reports') and old.status::text <> 'pending' then
    raise exception 'Granskade poster kan inte tas bort' using errcode = '42501';
  end if;
  if tg_table_name = 'deviations' and old.status::text <> 'open' then
    raise exception 'En avvikelse som börjat hanteras kan inte tas bort' using errcode = '42501';
  end if;
  if tg_table_name in ('materials', 'weld_reports') and exists (
    select 1 from public.deviations where material_id = old.id or weld_report_id = old.id
  ) then
    raise exception 'Posten har en avvikelse kopplad och kan inte tas bort' using errcode = '42501';
  end if;
  return old;
end $$;

drop trigger if exists materials_delete_guard on materials;
create trigger materials_delete_guard before delete on materials for each row execute function record_delete_guard();
drop trigger if exists weld_reports_delete_guard on weld_reports;
create trigger weld_reports_delete_guard before delete on weld_reports for each row execute function record_delete_guard();
drop trigger if exists deviations_delete_guard on deviations;
create trigger deviations_delete_guard before delete on deviations for each row execute function record_delete_guard();
drop trigger if exists hot_work_permits_delete_guard on hot_work_permits;
create trigger hot_work_permits_delete_guard before delete on hot_work_permits for each row execute function record_delete_guard();

-- Användare avaktiveras i stället för att tas bort, så att "registrerad av" och signaturer behåller sin person.
create or replace function users_delete_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null then
    raise exception 'Användare kan inte tas bort. Avaktivera kontot i stället.' using errcode = '42501';
  end if;
  return old;
end $$;

drop trigger if exists users_delete_guard on users;
create trigger users_delete_guard before delete on users for each row execute function users_delete_guard();

-- Lagring: admin får bara ta bort filer i logotypmappen (byte av logotyp).
-- Foton och signaturbilder hör till posterna och ska finnas kvar i PDF:en.
drop policy if exists attachments_delete on storage.objects;
create policy attachments_delete on storage.objects for delete to authenticated
  using (bucket_id = 'attachments'
         and (storage.foldername(name))[1] = (select public.auth_company_id())::text
         and (storage.foldername(name))[2] = 'logo'
         and (select public.auth_role()) = 'admin');

revoke execute on function record_delete_guard() from public, anon, authenticated;
revoke execute on function users_delete_guard()  from public, anon, authenticated;
