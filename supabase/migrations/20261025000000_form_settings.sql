-- Formulärinställningar per företag: vilka valfria fält som är obligatoriska
-- och förvalslistor (WPS, svetsmetoder, leverantörer). Valideras i appen;
-- admin uppdaterar via befintlig policy companies_update.
alter table companies add column form_settings jsonb not null default '{}'
  check (jsonb_typeof(form_settings) = 'object');
