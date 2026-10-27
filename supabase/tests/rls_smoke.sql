-- Röktest för RLS och statusregler. Körs i en transaktion som rullas tillbaka.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_smoke.sql
-- Varje misslyckad kontroll avbryter med ett felmeddelande.
begin;

create function pg_temp.fails(p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'FÖRVÄNTADE FEL men lyckades: %', p_sql using errcode = 'P0099';
exception
  when sqlstate 'P0099' then raise;
  when others then null;
end $$;

create function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'KONTROLL MISSLYCKADES: %', p_msg; end if;
end $$;

create function pg_temp.login(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_user::text, true);
$$;

do $$ begin
  execute format('grant usage on schema %s to authenticated', pg_my_temp_schema()::regnamespace);
  execute format('grant execute on all functions in schema %s to authenticated', pg_my_temp_schema()::regnamespace);
end $$;

-- Testdata (som superuser)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@a.se'),
  ('00000000-0000-0000-0000-0000000000a2', 'arbetsledare@a.se'),
  ('00000000-0000-0000-0000-0000000000a3', 'svetsare@a.se'),
  ('00000000-0000-0000-0000-0000000000a4', 'svetsare2@a.se'),
  ('00000000-0000-0000-0000-0000000000b1', 'admin@b.se');
insert into companies (id, name) values
  ('0000000a-0000-0000-0000-000000000000', 'Företag A'),
  ('0000000b-0000-0000-0000-000000000000', 'Företag B');
insert into users (id, email, full_name, role, company_id) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@a.se', 'Admin A', 'admin', '0000000a-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-0000000000a2', 'arbetsledare@a.se', 'Arbetsledare A', 'supervisor', '0000000a-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-0000000000a3', 'svetsare@a.se', 'Svetsare A', 'welder', '0000000a-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-0000000000a4', 'svetsare2@a.se', 'Svetsare A2', 'welder', '0000000a-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-0000000000b1', 'admin@b.se', 'Admin B', 'admin', '0000000b-0000-0000-0000-000000000000');
insert into projects (id, company_id, project_number, customer_name, title, created_by) values
  ('0000000a-0000-0000-0000-00000000000a', '0000000a-0000-0000-0000-000000000000', 'A-1', 'Kund A', 'Balkar', '00000000-0000-0000-0000-0000000000a1'),
  ('0000000a-0000-0000-0000-00000000000b', '0000000a-0000-0000-0000-000000000000', 'A-2', 'Kund A', 'Räcke', '00000000-0000-0000-0000-0000000000a1'),
  ('0000000b-0000-0000-0000-00000000000a', '0000000b-0000-0000-0000-000000000000', 'B-1', 'Kund B', 'Hemligt', '00000000-0000-0000-0000-0000000000b1');
insert into weld_reports (id, project_id, drawing_position, wps_reference, welder_id, welding_method, weld_date, visual_inspection_result, created_by) values
  ('0000000a-0000-0000-0000-0000000000f2', '0000000a-0000-0000-0000-00000000000b', 'P1', 'WPS-1', '00000000-0000-0000-0000-0000000000a3', '135', '2026-10-01', 'OK', '00000000-0000-0000-0000-0000000000a3');
insert into wps (id, company_id, reference, welding_method) values
  ('0000000a-0000-0000-0000-0000000000c0', '0000000a-0000-0000-0000-000000000000', 'WPS-A-0', '135'),
  ('0000000b-0000-0000-0000-0000000000c0', '0000000b-0000-0000-0000-000000000000', 'WPS-B-0', '135');

-- === Svetsare A ===
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-0000000000a3');

select pg_temp.check((select count(*) from projects) = 2, 'svetsare ser bara eget företags projekt');
select pg_temp.check((select count(*) from users) = 4, 'svetsare ser bara kollegor');
select pg_temp.fails($$insert into projects (company_id, project_number, customer_name, title) values ('0000000a-0000-0000-0000-000000000000', 'X', 'K', 'T')$$);

insert into materials (id, project_id, supplier, delivery_date, material_type, grade, charge_number, certificate_type, photo_urls)
values ('0000000a-0000-0000-0000-0000000000e1', '0000000a-0000-0000-0000-00000000000a', 'Stål AB', '2026-10-20', 'Plåt', 'S355J2', 'C123', '3.1', '{x.jpg}');
select pg_temp.check((select company_id from materials where id = '0000000a-0000-0000-0000-0000000000e1') = '0000000a-0000-0000-0000-000000000000', 'company_id ärvs från projekt');

select pg_temp.fails($$insert into materials (project_id, supplier, delivery_date, material_type, grade, charge_number, certificate_type, photo_urls, status) values ('0000000a-0000-0000-0000-00000000000a', 'S', '2026-10-20', 'P', 'G', 'C', '3.1', '{x.jpg}', 'approved')$$);
select pg_temp.fails($$insert into materials (project_id, supplier, delivery_date, material_type, grade, charge_number, certificate_type, photo_urls) values ('0000000b-0000-0000-0000-00000000000a', 'S', '2026-10-20', 'P', 'G', 'C', '3.1', '{x.jpg}')$$);
select pg_temp.fails($$insert into materials (project_id, supplier, delivery_date, material_type, grade, charge_number, certificate_type, photo_urls) values ('0000000a-0000-0000-0000-00000000000a', 'S', '2026-10-20', 'P', 'G', 'C', '3.1', '{}')$$);
select pg_temp.fails($$insert into materials (project_id, supplier, delivery_date, material_type, grade, charge_number, certificate_type, photo_urls) values ('0000000a-0000-0000-0000-00000000000a', 'S', '2026-10-20', 'P', 'G', 'C', '9.9', '{x.jpg}')$$);

update materials set status = 'deviation' where id = '0000000a-0000-0000-0000-0000000000e1';
select pg_temp.check((select checked_by from materials where id = '0000000a-0000-0000-0000-0000000000e1') = '00000000-0000-0000-0000-0000000000a3', 'checked_by sätts vid statusbyte');

-- Avvikelse: måste börja som open, koppling måste ligga i samma projekt.
select pg_temp.fails($$insert into deviations (project_id, type, description, disposition, status) values ('0000000a-0000-0000-0000-00000000000a', 'material', 'Fel', 'repair', 'in_progress')$$);
select pg_temp.fails($$insert into deviations (project_id, weld_report_id, type, description, disposition) values ('0000000a-0000-0000-0000-00000000000a', '0000000a-0000-0000-0000-0000000000f2', 'svets', 'Fel', 'repair')$$);
insert into deviations (id, project_id, material_id, type, description, disposition)
values ('0000000a-0000-0000-0000-0000000000d1', '0000000a-0000-0000-0000-00000000000a', '0000000a-0000-0000-0000-0000000000e1', 'material', 'Fel charge', 'contact_customer');

update deviations set status = 'in_progress', responsible_user_id = '00000000-0000-0000-0000-0000000000a3' where id = '0000000a-0000-0000-0000-0000000000d1';
select pg_temp.fails($$update deviations set status = 'resolved' where id = '0000000a-0000-0000-0000-0000000000d1'$$); -- saknar åtgärd
update deviations set action = 'Nytt certifikat från leverantör' where id = '0000000a-0000-0000-0000-0000000000d1';
select pg_temp.fails($$update deviations set status = 'resolved' where id = '0000000a-0000-0000-0000-0000000000d1'$$); -- saknar signatur
select pg_temp.fails($$update deviations set responsible_user_id = '00000000-0000-0000-0000-0000000000b1' where id = '0000000a-0000-0000-0000-0000000000d1'$$);

insert into signatures (record_type, record_id, signature_image_url, user_id)
values ('deviation', '0000000a-0000-0000-0000-0000000000d1', 'a/signatures/s.png', '00000000-0000-0000-0000-0000000000a1'); -- försök förfalska
select pg_temp.check((select user_id from signatures limit 1) = '00000000-0000-0000-0000-0000000000a3', 'signatur kan inte förfalskas');
update signatures set signed_at = '2000-01-01';
select pg_temp.check((select count(*) from signatures where signed_at < now() - interval '1 day') = 0, 'signatur oförändrad');

update deviations set status = 'resolved' where id = '0000000a-0000-0000-0000-0000000000d1';
select pg_temp.check((select resolved_at is not null from deviations where id = '0000000a-0000-0000-0000-0000000000d1'), 'resolved_at sätts');
select pg_temp.fails($$update deviations set status = 'closed' where id = '0000000a-0000-0000-0000-0000000000d1'$$);
select pg_temp.fails($$update deviations set status = 'in_progress' where id = '0000000a-0000-0000-0000-0000000000d1'$$);

select pg_temp.check((select count(*) from audit_log) = 0, 'svetsare kan inte läsa audit_log');
select pg_temp.fails($$insert into audit_log (action, entity_type) values ('x', 'y')$$);
select pg_temp.fails($$select register_pdf_export('0000000a-0000-0000-0000-00000000000a')$$);
select pg_temp.fails($$insert into storage.objects (bucket_id, name) values ('attachments', '0000000b-0000-0000-0000-000000000000/x/y.jpg')$$);
insert into storage.objects (bucket_id, name) values ('attachments', '0000000a-0000-0000-0000-000000000000/0000000a-0000-0000-0000-00000000000a/y.jpg');
update users set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.check((select role from users where id = '00000000-0000-0000-0000-0000000000a3') = 'welder', 'svetsare kan inte ge sig själv admin');

-- Svetsare kan inte ändra formulärinställningar.
update companies set form_settings = '{"required": {"material": ["notes"]}}';
select pg_temp.check((select form_settings = '{}' from companies where id = '0000000a-0000-0000-0000-000000000000'), 'svetsare kan inte ändra formulärinställningar');

-- WPS: svetsare läser men skapar och ändrar inte.
select pg_temp.check((select count(*) from wps) = 1, 'svetsare ser bara eget företags WPS');
select pg_temp.fails($$insert into wps (reference, welding_method, created_by) values ('WPS-X', '135', '00000000-0000-0000-0000-0000000000a3')$$);
update wps set notes = 'hack' where id = '0000000a-0000-0000-0000-0000000000c0';
select pg_temp.check((select notes from wps where id = '0000000a-0000-0000-0000-0000000000c0') is null, 'svetsare kan inte ändra WPS');

-- Svetsare 2 kan inte ändra någon annans post.
select pg_temp.login('00000000-0000-0000-0000-0000000000a4');
update weld_reports set notes = 'hack' where id = '0000000a-0000-0000-0000-0000000000f2';
select pg_temp.check((select notes from weld_reports where id = '0000000a-0000-0000-0000-0000000000f2') is null, 'annans svetsprotokoll orört');

-- === Arbetsledare A ===
select pg_temp.login('00000000-0000-0000-0000-0000000000a2');
update weld_reports set status = 'approved' where id = '0000000a-0000-0000-0000-0000000000f2';
select pg_temp.check((select checked_by from weld_reports where id = '0000000a-0000-0000-0000-0000000000f2') = '00000000-0000-0000-0000-0000000000a2', 'arbetsledare godkänner');
update deviations set status = 'closed' where id = '0000000a-0000-0000-0000-0000000000d1';
select pg_temp.check((select status from deviations where id = '0000000a-0000-0000-0000-0000000000d1') = 'closed', 'arbetsledare stänger');
insert into projects (company_id, project_number, customer_name, title) values ('0000000a-0000-0000-0000-000000000000', 'A-3', 'Kund C', 'Trappa');
select pg_temp.check((select count(*) from audit_log) > 5, 'arbetsledare läser audit_log');
select pg_temp.check((select count(*) from audit_log where action = 'update' and entity_type = 'deviations') >= 4, 'uppdateringar loggas');
select pg_temp.check(register_pdf_export('0000000a-0000-0000-0000-00000000000a') is not null, 'arbetsledare exporterar PDF');

-- WPS-register: arbetsledare skapar; company_id sätts från användaren.
insert into wps (id, company_id, reference, welding_method, current_min_a, current_max_a, heat_input_min_kj_mm, heat_input_max_kj_mm)
values ('0000000a-0000-0000-0000-0000000000c1', '0000000b-0000-0000-0000-000000000000', 'WPS-135-01', '135', 180, 280, 0.8, 1.5);
select pg_temp.check((select company_id from wps where id = '0000000a-0000-0000-0000-0000000000c1') = '0000000a-0000-0000-0000-000000000000', 'WPS får användarens företag');
select pg_temp.fails($$insert into wps (reference, welding_method) values ('WPS-135-01', '141')$$); -- unik referens
select pg_temp.fails($$insert into wps (reference, welding_method, current_min_a, current_max_a) values ('WPS-Y', '135', 300, 200)$$);
select pg_temp.fails($$insert into wps (reference, welding_method) values ('WPS-Z', 'MAG')$$);

-- Sträckenergi räknas av databasen; wps_reference fylls från WPS:en.
insert into weld_reports (id, project_id, drawing_position, wps_reference, wps_id, welder_id, welding_method, weld_date, visual_inspection_result,
                          voltage_v, current_a, arc_time_s, weld_length_mm, heat_input_kj_mm)
values ('0000000a-0000-0000-0000-0000000000f3', '0000000a-0000-0000-0000-00000000000a', 'P2', 'fel', '0000000a-0000-0000-0000-0000000000c1',
        '00000000-0000-0000-0000-0000000000a3', '135 MAG', '2026-10-27', 'OK', 25, 200, 60, 300, 99);
select pg_temp.check((select heat_input_kj_mm = 0.8 and wps_reference = 'WPS-135-01' from weld_reports where id = '0000000a-0000-0000-0000-0000000000f3'), 'sträckenergi räknas om och WPS-referens fylls i');
update weld_reports set heat_input_kj_mm = 5 where id = '0000000a-0000-0000-0000-0000000000f3';
select pg_temp.check((select heat_input_kj_mm from weld_reports where id = '0000000a-0000-0000-0000-0000000000f3') = 0.8, 'sträckenergi kan inte skrivas över');
select pg_temp.check(weld_k_factor('121') = 1.0 and weld_k_factor('111') = 0.8 and weld_k_factor('141 TIG') = 0.6
                     and weld_k_factor('15') = 0.6 and weld_k_factor('151') = 0.6 and weld_k_factor('999') is null, 'k-faktorer enligt EN 1011-1');
select pg_temp.fails($$update weld_reports set wps_id = '0000000b-0000-0000-0000-0000000000c0' where id = '0000000a-0000-0000-0000-0000000000f3'$$); -- annat företags WPS

-- Använd WPS: intervallen är låsta, anteckningar och aktiv går att ändra.
select pg_temp.fails($$update wps set heat_input_max_kj_mm = 2 where id = '0000000a-0000-0000-0000-0000000000c1'$$);
update wps set notes = 'Rev A', active = false where id = '0000000a-0000-0000-0000-0000000000c1';
select pg_temp.check((select notes = 'Rev A' and not active from wps where id = '0000000a-0000-0000-0000-0000000000c1'), 'arbetsledare ändrar anteckning och avaktiverar');
select pg_temp.fails($$insert into weld_reports (project_id, drawing_position, wps_reference, wps_id, welder_id, welding_method, weld_date, visual_inspection_result) values ('0000000a-0000-0000-0000-00000000000a', 'P3', 'x', '0000000a-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a3', '135', '2026-10-27', 'OK')$$);
update wps set current_max_a = 250 where id = '0000000a-0000-0000-0000-0000000000c0'; -- oanvänd WPS går att ändra
select pg_temp.check((select current_max_a from wps where id = '0000000a-0000-0000-0000-0000000000c0') = 250, 'oanvänd WPS går att ändra');
select pg_temp.check((select count(*) from audit_log where entity_type = 'wps') >= 3, 'WPS-ändringar loggas');

-- === Admin A ===
select pg_temp.login('00000000-0000-0000-0000-0000000000a1');
select pg_temp.check(register_pdf_export('0000000a-0000-0000-0000-00000000000a') is not null, 'admin exporterar PDF');
update companies set form_settings = '{"required": {"material": ["notes"]}}' where id = '0000000a-0000-0000-0000-000000000000';
select pg_temp.check((select form_settings -> 'required' -> 'material' ->> 0 = 'notes' from companies where id = '0000000a-0000-0000-0000-000000000000'), 'admin ändrar formulärinställningar');
select pg_temp.fails($$update companies set form_settings = '[]' where id = '0000000a-0000-0000-0000-000000000000'$$);

-- === Admin B (annat företag) ===
select pg_temp.login('00000000-0000-0000-0000-0000000000b1');
select pg_temp.check((select count(*) from projects) = 1, 'företag B ser bara sitt projekt');
select pg_temp.check((select count(*) from materials) + (select count(*) from deviations) + (select count(*) from signatures) + (select count(*) from weld_reports) = 0, 'företag B ser inga poster från A');
select pg_temp.check((select count(*) from storage.objects) = 0, 'företag B ser inga filer från A');
select pg_temp.check((select count(*) from wps) = 1, 'företag B ser bara sin WPS');
select pg_temp.fails($$select register_pdf_export('0000000a-0000-0000-0000-00000000000a')$$);
update users set role = 'welder' where id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.check((select count(*) from users) = 1, 'företag B ser bara egna användare');

reset role;
select pg_temp.check((select role from users where id = '00000000-0000-0000-0000-0000000000a1') = 'admin', 'B kan inte ändra A:s användare');

-- === Service role (seed): auth.uid() saknas, angivna värden gäller ===
select set_config('request.jwt.claim.sub', '', true);
insert into materials (id, project_id, supplier, delivery_date, material_type, grade, charge_number, certificate_type, photo_urls, status, checked_by, checked_at, created_by)
values ('0000000a-0000-0000-0000-0000000000e9', '0000000a-0000-0000-0000-00000000000b', 'S', '2026-10-01', 'P', 'G', 'C', '3.1', '{x.jpg}', 'approved',
        '00000000-0000-0000-0000-0000000000a2', '2026-10-02T10:00:00Z', '00000000-0000-0000-0000-0000000000a3');
select pg_temp.check((select checked_by = '00000000-0000-0000-0000-0000000000a2' and checked_at = '2026-10-02T10:00:00Z' from materials where id = '0000000a-0000-0000-0000-0000000000e9'), 'seed behåller checked_by/checked_at');
insert into signatures (record_type, record_id, user_id, signed_at, signature_image_url)
values ('material', '0000000a-0000-0000-0000-0000000000e9', '00000000-0000-0000-0000-0000000000a2', '2026-10-02T10:00:00Z', 'a/signatures/x.png');
select pg_temp.check((select user_id = '00000000-0000-0000-0000-0000000000a2' and signed_at = '2026-10-02T10:00:00Z' from signatures where record_id = '0000000a-0000-0000-0000-0000000000e9'), 'seed behåller signerare och tid');
select pg_temp.check((select user_id is null from audit_log where entity_id = '0000000a-0000-0000-0000-0000000000e9' and action = 'insert'), 'seed loggas utan användare');

select 'ALLA KONTROLLER OK' as resultat;
rollback;
