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

-- Signaturer skrivs bara via RPC, aldrig direkt.
select pg_temp.fails($$insert into signatures (record_type, record_id, signature_image_url) values ('deviation', '0000000a-0000-0000-0000-0000000000d1', '0000000a-0000-0000-0000-000000000000/signatures/direkt.png')$$);
-- Signaturbild i fel mapp nekas.
select pg_temp.fails($$select update_deviation_status_atomic('0000000a-0000-0000-0000-0000000000d1', 'resolved', null, null, '0000000b-0000-0000-0000-000000000000/signatures/s.png')$$);
select pg_temp.fails($$select update_deviation_status_atomic('0000000a-0000-0000-0000-0000000000d1', 'resolved', null, null, null)$$); -- saknar signatur
select update_deviation_status_atomic('0000000a-0000-0000-0000-0000000000d1', 'resolved', null, null, '0000000a-0000-0000-0000-000000000000/signatures/s.png');
select pg_temp.check((select user_id from signatures limit 1) = '00000000-0000-0000-0000-0000000000a3', 'signaturen tillhör inloggad användare');
update signatures set signed_at = '2000-01-01';
select pg_temp.check((select count(*) from signatures where signed_at < now() - interval '1 day') = 0, 'signatur oförändrad');
select pg_temp.check((select resolved_at is not null from deviations where id = '0000000a-0000-0000-0000-0000000000d1'), 'resolved_at sätts');
select pg_temp.fails($$update deviations set status = 'closed' where id = '0000000a-0000-0000-0000-0000000000d1'$$);
select pg_temp.fails($$update deviations set status = 'in_progress' where id = '0000000a-0000-0000-0000-0000000000d1'$$);
select pg_temp.fails($$update deviations set description = 'Omskriven' where id = '0000000a-0000-0000-0000-0000000000d1'$$);
select pg_temp.check((select description from deviations where id = '0000000a-0000-0000-0000-0000000000d1') = 'Fel charge', 'löst avvikelse är låst');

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
select pg_temp.fails($$update weld_reports set status = 'approved' where id = '0000000a-0000-0000-0000-0000000000f2'$$); -- utan signatur
select pg_temp.fails($$select review_inspection_atomic('weld_report', '0000000a-0000-0000-0000-0000000000f2', 'approved', null, null)$$);
select review_inspection_atomic('weld_report', '0000000a-0000-0000-0000-0000000000f2', 'approved', 'Utan anmärkning', '0000000a-0000-0000-0000-000000000000/signatures/w.png');
select pg_temp.check((select checked_by from weld_reports where id = '0000000a-0000-0000-0000-0000000000f2') = '00000000-0000-0000-0000-0000000000a2', 'arbetsledare godkänner');
select pg_temp.fails($$update weld_reports set notes = 'Ändrad efter godkännande' where id = '0000000a-0000-0000-0000-0000000000f2'$$);
select pg_temp.fails($$select review_inspection_atomic('weld_report', '0000000a-0000-0000-0000-0000000000f2', 'rework', null, null)$$);
select pg_temp.fails($$update deviations set status = 'closed' where id = '0000000a-0000-0000-0000-0000000000d1'$$); -- utan egen signatur
select update_deviation_status_atomic('0000000a-0000-0000-0000-0000000000d1', 'closed', null, null, '0000000a-0000-0000-0000-000000000000/signatures/c.png');
select pg_temp.check((select status from deviations where id = '0000000a-0000-0000-0000-0000000000d1') = 'closed', 'arbetsledare stänger');
insert into projects (company_id, project_number, customer_name, title) values ('0000000a-0000-0000-0000-000000000000', 'A-3', 'Kund C', 'Trappa');
select pg_temp.check((select count(*) from audit_log) > 5, 'arbetsledare läser audit_log');
select pg_temp.check((select count(*) from audit_log where action = 'update' and entity_type = 'deviations') >= 4, 'uppdateringar loggas');
select pg_temp.check(register_pdf_export('0000000a-0000-0000-0000-00000000000a') is not null, 'arbetsledare exporterar PDF');

select pg_temp.fails($$select update_deviation_status_atomic('0000000a-0000-0000-0000-0000000000d1', 'closed', null, null, '0000000a-0000-0000-0000-000000000000/signatures/c2.png')$$); -- stängd är låst

-- Granskad men ej godkänd post: innehållet är låst, status och kommentar kan ändras.
select review_inspection_atomic('material', '0000000a-0000-0000-0000-0000000000e1', 'deviation', 'Fel intyg', null);
select pg_temp.fails($$update materials set charge_number = 'Ändrad' where id = '0000000a-0000-0000-0000-0000000000e1'$$);
select pg_temp.fails($$update materials set created_by = '00000000-0000-0000-0000-0000000000a2' where id = '0000000a-0000-0000-0000-0000000000e1'$$);
select pg_temp.fails($$insert into materials (project_id, supplier, delivery_date, material_type, grade, charge_number, certificate_type, photo_urls, status) values ('0000000a-0000-0000-0000-00000000000a', 'S', '2026-10-20', 'P', 'G', 'C', '3.1', '{x.jpg}', 'approved')$$);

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

-- Granskat protokoll: processdatan låses med resten av innehållet, och omräkningen
-- av sträckenergin löser inte ut låsningen.
select review_inspection_atomic('weld_report', '0000000a-0000-0000-0000-0000000000f3', 'deviation', 'Utanför WPS', null);
select pg_temp.check((select status = 'deviation' and heat_input_kj_mm = 0.8 from weld_reports where id = '0000000a-0000-0000-0000-0000000000f3'), 'granskning fungerar med processdata');
select pg_temp.fails($$update weld_reports set current_a = 210 where id = '0000000a-0000-0000-0000-0000000000f3'$$);

-- === Admin A ===
select pg_temp.login('00000000-0000-0000-0000-0000000000a1');

-- Avaktiverad användare tappar all åtkomst direkt; ingen kan avaktivera sig själv.
select pg_temp.fails($$update users set deactivated_at = now() where id = '00000000-0000-0000-0000-0000000000a1'$$);
update users set deactivated_at = now() where id = '00000000-0000-0000-0000-0000000000a4';
select pg_temp.login('00000000-0000-0000-0000-0000000000a4');
select pg_temp.check((select count(*) from projects) + (select count(*) from users) + (select count(*) from materials) = 0, 'avaktiverad användare ser ingenting');
select pg_temp.fails($$insert into deviations (project_id, type, description, disposition) values ('0000000a-0000-0000-0000-00000000000a', 'other', 'X', 'repair')$$);
select pg_temp.login('00000000-0000-0000-0000-0000000000a1');
update users set deactivated_at = null where id = '00000000-0000-0000-0000-0000000000a4';
select pg_temp.check(register_pdf_export('0000000a-0000-0000-0000-00000000000a') is not null, 'admin exporterar PDF');
update companies set form_settings = '{"required": {"material": ["notes"]}}' where id = '0000000a-0000-0000-0000-000000000000';
select pg_temp.check((select form_settings -> 'required' -> 'material' ->> 0 = 'notes' from companies where id = '0000000a-0000-0000-0000-000000000000'), 'admin ändrar formulärinställningar');
select pg_temp.fails($$update companies set form_settings = '[]' where id = '0000000a-0000-0000-0000-000000000000'$$);

-- Radering: granskat, signerat eller under hantering går inte att ta bort.
select pg_temp.fails($$delete from weld_reports where id = '0000000a-0000-0000-0000-0000000000f2'$$); -- godkänd och signerad
select pg_temp.fails($$delete from materials where id = '0000000a-0000-0000-0000-0000000000e1'$$);    -- granskad, kopplad avvikelse
select pg_temp.fails($$delete from deviations where id = '0000000a-0000-0000-0000-0000000000d1'$$);   -- stängd
select pg_temp.fails($$delete from projects where id = '0000000a-0000-0000-0000-00000000000a'$$);     -- kaskad når låsta poster
select pg_temp.fails($$delete from users where id = '00000000-0000-0000-0000-0000000000a4'$$);        -- avaktivera i stället
select pg_temp.check((select count(*) from weld_reports where id = '0000000a-0000-0000-0000-0000000000f2') = 1, 'godkänt svetsprotokoll finns kvar');
-- Ogranskad post utan koppling kan tas bort, liksom ett tomt projekt.
insert into materials (id, project_id, supplier, delivery_date, material_type, grade, charge_number, certificate_type, photo_urls)
values ('0000000a-0000-0000-0000-0000000000e7', '0000000a-0000-0000-0000-00000000000a', 'S', '2026-10-20', 'P', 'G', 'C', '3.1', '{x.jpg}');
delete from materials where id = '0000000a-0000-0000-0000-0000000000e7';
select pg_temp.check((select count(*) from materials where id = '0000000a-0000-0000-0000-0000000000e7') = 0, 'ogranskad post kan tas bort');
delete from projects where project_number = 'A-3';
select pg_temp.check((select count(*) from projects where project_number = 'A-3') = 0, 'tomt projekt kan tas bort');
-- Lagring: bara logotyper kan tas bort.
insert into storage.objects (bucket_id, name) values ('attachments', '0000000a-0000-0000-0000-000000000000/logo/gammal.png');
delete from storage.objects where name = '0000000a-0000-0000-0000-000000000000/logo/gammal.png';
select pg_temp.check((select count(*) from storage.objects where name = '0000000a-0000-0000-0000-000000000000/logo/gammal.png') = 0, 'admin kan byta logotyp');
delete from storage.objects where name = '0000000a-0000-0000-0000-000000000000/0000000a-0000-0000-0000-00000000000a/y.jpg';
select pg_temp.check((select count(*) from storage.objects where name = '0000000a-0000-0000-0000-000000000000/0000000a-0000-0000-0000-00000000000a/y.jpg') = 1, 'foton kan inte tas bort');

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
values ('material', '0000000a-0000-0000-0000-0000000000e9', '00000000-0000-0000-0000-0000000000a2', '2026-10-02T10:00:00Z', '0000000a-0000-0000-0000-000000000000/signatures/x.png');
select pg_temp.check((select user_id = '00000000-0000-0000-0000-0000000000a2' and signed_at = '2026-10-02T10:00:00Z' from signatures where record_id = '0000000a-0000-0000-0000-0000000000e9'), 'seed behåller signerare och tid');
select pg_temp.check((select user_id is null from audit_log where entity_id = '0000000a-0000-0000-0000-0000000000e9' and action = 'insert'), 'seed loggas utan användare');

-- === Heta Arbeten (SBF 2023) RLS, Atomiska RPC & Tillståndsmaskin ===

-- 1. Svetsare får inte skapa Heta Arbeten-tillstånd (varken via INSERT eller atomisk RPC)
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-0000000000a3');
select pg_temp.fails($$insert into hot_work_permits (
  id, project_id, permit_number, workplace_location, work_method, valid_from, valid_until,
  operator_name, operator_cert_id, operator_cert_valid_until, operator_cert_source,
  fire_watch_name, fire_watch_cert_id, fire_watch_cert_source, extinguisher_spec, post_watch_minutes, checklist
) values (
  '0000000a-0000-0000-0000-0000000000b1', '0000000a-0000-0000-0000-00000000000a', 'HA-2026-001',
  'Verkstad Hall A', '135 MAG', '2026-10-26T07:00:00Z', '2026-10-26T16:00:00Z',
  'Wilma', 'HA-1', '2028-12-31', 'manual_id06_portal',
  'Sven', 'HA-2', 'manual_sbf_portal', '2x6kg', 60,
  '[{"id":"1","checked":true},{"id":"2","checked":true},{"id":"3","checked":true},{"id":"4","checked":true},{"id":"5","checked":true},{"id":"6","checked":true}]'::jsonb
)$$);

select pg_temp.fails($$select create_hot_work_permit_atomic(
  '0000000a-0000-0000-0000-00000000000a', 'HA-2026-001', 'Verkstad Hall A', '135 MAG',
  '2026-10-26T07:00:00Z', '2026-10-26T16:00:00Z',
  'Wilma', 'HA-1', '2028-12-31', 'manual_id06_portal',
  'Sven', 'HA-2', '2028-12-31', 'manual_sbf_portal',
  '2x6kg', 'SBF 2023:1 (minst 60 min)', 60,
  '[{"id":"1","checked":true},{"id":"2","checked":true},{"id":"3","checked":true},{"id":"4","checked":true},{"id":"5","checked":true},{"id":"6","checked":true}]'::jsonb,
  null, '0000000a-0000-0000-0000-000000000000/signatures/hw-fail.png', null
)$$);

-- 2. Arbetsledare nekas om någon SBF-regel är checked: false eller om certifikat löpt ut
select pg_temp.login('00000000-0000-0000-0000-0000000000a2');
select pg_temp.fails($$select create_hot_work_permit_atomic(
  '0000000a-0000-0000-0000-00000000000a', 'HA-2026-001', 'Verkstad Hall A', '135 MAG',
  '2026-10-26T07:00:00Z', '2026-10-26T16:00:00Z',
  'Wilma', 'HA-1', '2028-12-31', 'manual_id06_portal',
  'Sven', 'HA-2', '2028-12-31', 'manual_sbf_portal',
  '2x6kg', 'SBF 2023:1 (minst 60 min)', 60,
  '[{"id":"1","checked":true},{"id":"2","checked":false},{"id":"3","checked":true},{"id":"4","checked":true},{"id":"5","checked":true},{"id":"6","checked":true}]'::jsonb,
  null, '0000000a-0000-0000-0000-000000000000/signatures/hw-fail-check.png', null
)$$);

-- Utgånget certifikat nekas
select pg_temp.fails($$select create_hot_work_permit_atomic(
  '0000000a-0000-0000-0000-00000000000a', 'HA-2026-001', 'Verkstad Hall A', '135 MAG',
  '2026-10-26T07:00:00Z', '2026-10-26T16:00:00Z',
  'Wilma', 'HA-1', '2025-01-01', 'manual_id06_portal',
  'Sven', 'HA-2', '2028-12-31', 'manual_sbf_portal',
  '2x6kg', 'SBF 2023:1 (minst 60 min)', 60,
  '[{"id":"1","checked":true},{"id":"2","checked":true},{"id":"3","checked":true},{"id":"4","checked":true},{"id":"5","checked":true},{"id":"6","checked":true}]'::jsonb,
  null, '0000000a-0000-0000-0000-000000000000/signatures/hw-fail-exp.png', null
)$$);

-- 3. Klientinput kan inte sätta external_api som källa
select pg_temp.fails($$select create_hot_work_permit_atomic(
  '0000000a-0000-0000-0000-00000000000a', 'HA-2026-001', 'Verkstad Hall A', '135 MAG',
  '2026-10-26T07:00:00Z', '2026-10-26T16:00:00Z',
  'Wilma', 'HA-1', '2028-12-31', 'external_api',
  'Sven', 'HA-2', '2028-12-31', 'manual_sbf_portal',
  '2x6kg', 'SBF 2023:1 (minst 60 min)', 60,
  '[{"id":"1","checked":true},{"id":"2","checked":true},{"id":"3","checked":true},{"id":"4","checked":true},{"id":"5","checked":true},{"id":"6","checked":true}]'::jsonb,
  null, '0000000a-0000-0000-0000-000000000000/signatures/hw-fail-ext.png', null
)$$);

-- 4. Atomisk transaktion: Om signaturen är ogiltig (t.ex. saknar /signatures/ i sökväg) rullas även tillståndet tillbaka
select pg_temp.fails($$select create_hot_work_permit_atomic(
  '0000000a-0000-0000-0000-00000000000a', 'HA-2026-ATOMIC-FAIL', 'Verkstad Hall A', '135 MAG',
  '2026-10-26T07:00:00Z', '2026-10-26T16:00:00Z',
  'Wilma', 'HA-1', '2028-12-31', 'manual_id06_portal',
  'Sven', 'HA-2', '2028-12-31', 'manual_sbf_portal',
  '2x6kg', 'SBF 2023:1 (minst 60 min)', 60,
  '[{"id":"1","checked":true},{"id":"2","checked":true},{"id":"3","checked":true},{"id":"4","checked":true},{"id":"5","checked":true},{"id":"6","checked":true}]'::jsonb,
  null, 'invalid-path-without-bucket.png', null
)$$);
select pg_temp.check((select count(*) from hot_work_permits where permit_number = 'HA-2026-ATOMIC-FAIL') = 0, 'atomisk rollback om signatur misslyckas');

-- 5. Arbetsledare skapar giltigt tillstånd atomiskt med signatur
select pg_temp.check(create_hot_work_permit_atomic(
  '0000000a-0000-0000-0000-00000000000a', 'HA-2026-001', 'Verkstad Hall A', '135 MAG',
  '2026-10-26T07:00:00Z', '2026-10-26T16:00:00Z',
  'Wilma', 'HA-1', '2028-12-31', 'manual_id06_portal',
  'Sven', 'HA-2', '2028-12-31', 'manual_sbf_portal',
  '2x6kg', 'SBF 2023:1 (minst 60 min)', 60,
  '[{"id":"1","checked":true},{"id":"2","checked":true},{"id":"3","checked":true},{"id":"4","checked":true},{"id":"5","checked":true},{"id":"6","checked":true}]'::jsonb,
  'Initial notering', '0000000a-0000-0000-0000-000000000000/signatures/hw-issue-1.png', 'iphash1'
) is not null, 'arbetsledare skapar tillstånd atomiskt');

-- Verifiera att manuellt kontrollerat certifikat har operator_verification_mode = manual_check
select pg_temp.check((select operator_verification_mode = 'manual_check' from hot_work_permits where permit_number = 'HA-2026-001'), 'manuell kontroll markeras som manual_check');

-- 6. Signaturbild kan inte återanvändas på en annan post (signatures_unique_image_idx)
select pg_temp.fails($$insert into signatures (record_type, record_id, signature_image_url)
  select 'hot_work', id, '0000000a-0000-0000-0000-000000000000/signatures/hw-issue-1.png' from hot_work_permits where permit_number = 'HA-2026-001'$$);

-- 7. Kritiska fält på aktivt tillstånd är låsta och kan inte ändras efter utfärdande
select pg_temp.fails($$update hot_work_permits set workplace_location = 'Annan plats' where permit_number = 'HA-2026-001'$$);
select pg_temp.fails($$update hot_work_permits set post_watch_minutes = 15 where permit_number = 'HA-2026-001'$$);
select pg_temp.fails($$update hot_work_permits set operator_cert_id = 'HACK' where permit_number = 'HA-2026-001'$$);
select pg_temp.fails($$update hot_work_permits set fire_watch_user_id = '00000000-0000-0000-0000-0000000000a4' where permit_number = 'HA-2026-001'$$);

-- 7b. Negativa tester: Direkt UPDATE kan inte förfalska livscykel- eller statusövergångar (bypass av RPC)
-- Svetsare (icke-arbetsledare) nekas direkt UPDATE helt av RLS hot_work_permits_update (0 rader uppdateras)
select pg_temp.login('00000000-0000-0000-0000-0000000000a3');
update hot_work_permits set notes = 'Svetsare ändrar notering', status = 'completed' where permit_number = 'HA-2026-001';
select pg_temp.check((select notes from hot_work_permits where permit_number = 'HA-2026-001') = 'Initial notering', 'svetsare kan inte ändra notering på tillstånd via direkt UPDATE');
select pg_temp.check((select status from hot_work_permits where permit_number = 'HA-2026-001') = 'active', 'svetsare kan inte ändra status via direkt UPDATE');
update hot_work_permits set post_watch_completed_at = now(), revoked_at = now() where permit_number = 'HA-2026-001';
select pg_temp.check((select post_watch_completed_at from hot_work_permits where permit_number = 'HA-2026-001') is null, 'svetsare kan inte ändra post_watch_completed_at');
select pg_temp.check((select revoked_at from hot_work_permits where permit_number = 'HA-2026-001') is null, 'svetsare kan inte ändra revoked_at');

-- Arbetsledare har UPDATE-behörighet för icke-kritiska metadata (notes), men direkt UPDATE av skyddade fält nekas av trigger
select pg_temp.login('00000000-0000-0000-0000-0000000000a2');
select pg_temp.fails($$update hot_work_permits set status = 'completed' where permit_number = 'HA-2026-001'$$);
select pg_temp.fails($$update hot_work_permits set work_ended_at = now() where permit_number = 'HA-2026-001'$$);
select pg_temp.fails($$update hot_work_permits set post_watch_completed_at = now() where permit_number = 'HA-2026-001'$$);
select pg_temp.fails($$update hot_work_permits set revoked_at = now(), revoked_reason = 'faked' where permit_number = 'HA-2026-001'$$);
-- Arbetsledare kan dock uppdatera tillåtna fria fält (t.ex. notes):
update hot_work_permits set notes = 'Uppdaterad notering från arbetsledare' where permit_number = 'HA-2026-001';
select pg_temp.check((select notes from hot_work_permits where permit_number = 'HA-2026-001') = 'Uppdaterad notering från arbetsledare', 'arbetsledare kan uppdatera fria noteringar');

-- 8. Efterbevakning kan inte slutföras innan work_ended_at har registrerats
select pg_temp.fails($$select complete_hot_work_fire_watch_atomic(
  (select id from hot_work_permits where permit_number = 'HA-2026-001'),
  '0000000a-0000-0000-0000-000000000000/signatures/hw-early.png', 'För tidigt', null
)$$);

-- 9. Starta efterbevakning (work_ended_at sätts till servertid now())
select pg_temp.check(start_hot_work_fire_watch_atomic(
  (select id from hot_work_permits where permit_number = 'HA-2026-001')
) is not null, 'startar efterbevakning');

-- 10. Efterbevakning kan inte slutföras innan hela post_watch_minutes (60 min) har passerat enligt servertid
select pg_temp.fails($$select complete_hot_work_fire_watch_atomic(
  (select id from hot_work_permits where permit_number = 'HA-2026-001'),
  '0000000a-0000-0000-0000-000000000000/signatures/hw-before-60m.png', 'Innan 60 min', null
)$$);

-- 11. Brandvaktens identitet & behörighetskontroll:
-- Skapa två tillstånd:
-- HA-2026-002: extern brandvakt (fire_watch_user_id is null)
-- HA-2026-003: utsedd intern brandvakt = Svetsare A4 (00000000-0000-0000-0000-0000000000a4)
reset role;
select set_config('request.jwt.claim.sub', '', true);
insert into hot_work_permits (
  id, project_id, permit_number, workplace_location, work_method, valid_from, valid_until,
  issuer_id, operator_name, operator_cert_id, operator_cert_valid_until, operator_cert_source,
  fire_watch_name, fire_watch_cert_id, fire_watch_cert_source, fire_watch_user_id, extinguisher_spec,
  post_watch_regulation, post_watch_minutes, work_ended_at, checklist, created_by
) values (
  '0000000a-0000-0000-0000-0000000000b2', '0000000a-0000-0000-0000-00000000000a', 'HA-2026-002',
  'Verkstad Hall B', '135 MAG', now() - interval '4 hours', now() + interval '4 hours',
  '00000000-0000-0000-0000-0000000000a2', 'Wilma', 'HA-1', (now() + interval '1 year')::date, 'manual_id06_portal',
  'Sven Extern', 'HA-2', 'manual_sbf_portal', null, '2x6kg',
  'SBF 2023:1 (minst 60 min)', 60, now() - interval '65 minutes',
  '[{"id":"1","checked":true},{"id":"2","checked":true},{"id":"3","checked":true},{"id":"4","checked":true},{"id":"5","checked":true},{"id":"6","checked":true}]'::jsonb,
  '00000000-0000-0000-0000-0000000000a2'
), (
  '0000000a-0000-0000-0000-0000000000b3', '0000000a-0000-0000-0000-00000000000a', 'HA-2026-003',
  'Montagebås Hall C', '111 MMA', now() - interval '4 hours', now() + interval '4 hours',
  '00000000-0000-0000-0000-0000000000a2', 'Wilma', 'HA-1', (now() + interval '1 year')::date, 'manual_id06_portal',
  'Svetsare A4', 'HA-3', 'manual_sbf_portal', '00000000-0000-0000-0000-0000000000a4', '2x6kg',
  'SBF 2023:1 (minst 60 min)', 60, now() - interval '65 minutes',
  '[{"id":"1","checked":true},{"id":"2","checked":true},{"id":"3","checked":true},{"id":"4","checked":true},{"id":"5","checked":true},{"id":"6","checked":true}]'::jsonb,
  '00000000-0000-0000-0000-0000000000a2'
);

-- Test 11a: Extern brandvakt (HA-2026-002)
-- En vanlig svetsare (A3) får INTE signera/slutföra för extern brandvakt (kräver arbetsledare/admin attestering)
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-0000000000a3');
select pg_temp.fails($$select complete_hot_work_fire_watch_atomic(
  '0000000a-0000-0000-0000-0000000000b2',
  '0000000a-0000-0000-0000-000000000000/signatures/hw-complete-ext-by-welder.png',
  'Svetsare försöker stänga extern brandvakt',
  null
)$$);

-- Arbetsledare (A2) får däremot attestera och signera efterbevakning för extern brandvakt
select pg_temp.login('00000000-0000-0000-0000-0000000000a2');
select complete_hot_work_fire_watch_atomic(
  '0000000a-0000-0000-0000-0000000000b2',
  '0000000a-0000-0000-0000-000000000000/signatures/hw-complete-ext-by-mgr.png',
  'Arbetsledare attesterar extern efterbevakning klar',
  'iphash-ext'
);
select pg_temp.check((select status = 'completed' and post_watch_completed_by = '00000000-0000-0000-0000-0000000000a2' from hot_work_permits where id = '0000000a-0000-0000-0000-0000000000b2'), 'arbetsledare kan attestera extern efterbevakning');

-- Test 11b: Intern brandvakt (HA-2026-003, utsedd = Svetsare A4)
-- En annan svetsare (A3) i samma företag får INTE slutföra/signera A4:s efterbevakning
select pg_temp.login('00000000-0000-0000-0000-0000000000a3');
select pg_temp.fails($$select complete_hot_work_fire_watch_atomic(
  '0000000a-0000-0000-0000-0000000000b3',
  '0000000a-0000-0000-0000-000000000000/signatures/hw-complete-imposter.png',
  'Svetsare A3 försöker signera brandvakt A4',
  null
)$$);

-- Den utsedda brandvakten (Svetsare A4) kan slutföra och signera
select pg_temp.login('00000000-0000-0000-0000-0000000000a4');
select complete_hot_work_fire_watch_atomic(
  '0000000a-0000-0000-0000-0000000000b3',
  '0000000a-0000-0000-0000-000000000000/signatures/hw-complete-a4.png',
  'Efterbevakning utförd och klar av utsedd brandvakt A4',
  'iphash-a4'
);
select pg_temp.check((select status = 'completed' and post_watch_completed_by = '00000000-0000-0000-0000-0000000000a4' from hot_work_permits where id = '0000000a-0000-0000-0000-0000000000b3'), 'utsedd brandvakt A4 slutför efterbevakning');

-- 12. Redan slutfört tillstånd kan inte slutföras igen eller ändras
select pg_temp.fails($$select complete_hot_work_fire_watch_atomic(
  '0000000a-0000-0000-0000-0000000000b2',
  '0000000a-0000-0000-0000-000000000000/signatures/hw-complete-dup.png',
  'Dubbel',
  null
)$$);
select pg_temp.fails($$update hot_work_permits set notes = 'Ändring efter avslut' where id = '0000000a-0000-0000-0000-0000000000b2'$$);

-- 13. Återkallelse: Svetsare får inte återkalla, men arbetsledare får återkalla aktivt tillstånd med orsak
select pg_temp.login('00000000-0000-0000-0000-0000000000a3');
select pg_temp.fails($$select revoke_hot_work_permit_atomic(
  (select id from hot_work_permits where permit_number = 'HA-2026-001'),
  'Svetsare försöker återkalla'
)$$);
select pg_temp.login('00000000-0000-0000-0000-0000000000a2');
select pg_temp.fails($$select revoke_hot_work_permit_atomic(
  (select id from hot_work_permits where permit_number = 'HA-2026-001'),
  '   '
)$$);
select revoke_hot_work_permit_atomic(
  (select id from hot_work_permits where permit_number = 'HA-2026-001'),
  'Brandfarlig gas upptäckt i intilliggande utrymme'
);
select pg_temp.check((select status = 'revoked' and revoked_at is not null and revoked_by = '00000000-0000-0000-0000-0000000000a2' from hot_work_permits where permit_number = 'HA-2026-001'), 'arbetsledare återkallar tillstånd');

-- Tillstånd för heta arbeten kan inte tas bort, inte ens av admin.
select pg_temp.login('00000000-0000-0000-0000-0000000000a1');
select pg_temp.fails($$delete from hot_work_permits where permit_number = 'HA-2026-001'$$);
select pg_temp.check((select count(*) from hot_work_permits where permit_number = 'HA-2026-001') = 1, 'tillstånd finns kvar');

-- 14. Företag B ser inga Heta Arbeten-tillstånd från A och kan inte anropa assert_same_company för Företag A
select pg_temp.login('00000000-0000-0000-0000-0000000000b1');
select pg_temp.check((select count(*) from hot_work_permits) = 0, 'företag B ser inga Heta Arbeten-tillstånd från A');
select pg_temp.fails($$select assert_same_company('00000000-0000-0000-0000-0000000000a1', '0000000a-0000-0000-0000-000000000000')$$);

reset role;
-- 15. Signaturer är oföränderliga även för privilegierad roll (signatures_immutable trigger)
select pg_temp.fails($$update signatures set signed_at = '2000-01-01' where record_type = 'hot_work'$$);

select 'ALLA KONTROLLER OK' as resultat;
rollback;
