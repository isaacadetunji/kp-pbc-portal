/* Bridge tools. Same session as jobs_test.sql. */
select pg_temp.as_super();
insert into auth.users (email, raw_app_meta_data, raw_user_meta_data) values ('d.rival@co.test', '{}', '{"full_name":"Rival Client"}');
insert into public.clients (id, external_id, name) values ('d2222222-2222-2222-2222-222222222222', 'D-2', 'Dash Rival Ltd');
insert into public.client_contacts (client_id, full_name, email) values ('d2222222-2222-2222-2222-222222222222', 'Rival Client', 'd.rival@co.test');
create or replace function pg_temp.item(p_eng text, p_code text) returns uuid language sql security definer as $$
  select id from public.request_items where engagement_id = current_setting(p_eng)::uuid and code = p_code $$;
grant execute on all functions in schema pg_temp to authenticated;

/* library */
select pg_temp.act_as('d.member@kp.test');
select pg_temp.expect_error($$insert into public.checklist_templates (unit_id, name) values (current_setting('test.aud')::uuid, 'Mine')$$, 'row-level security', 'staff without the checklist permission cannot add a template');
select pg_temp.act_as('d.admin@kp.test');
insert into public.checklist_templates (id, unit_id, industry_id, name) values ('d3333333-3333-3333-3333-333333333333', current_setting('test.aud')::uuid,
  (select id from public.industries where name = 'Fintech'), 'Fintech audit');
select pg_temp.assert(public.copy_master_to_template('d3333333-3333-3333-3333-333333333333', current_setting('test.sa')::uuid) > 60, 'a template can start from the master checklist');
insert into public.checklist_template_items (template_id, code, title, folder, is_critical, sort_order) values
  ('d3333333-3333-3333-3333-333333333333', 'FT-01', 'CBN licence and conditions', '20 Regulatory', true, 1);
select set_config('test.py', public.create_engagement_from_checklist(jsonb_build_object('client_id', 'd1111111-1111-1111-1111-111111111111',
  'engagement_type_id', current_setting('test.sa'), 'name', 'Prior FY2031', 'period_end', '2031-12-31', 'lead_id', pg_temp.uid('d.lead@kp.test'),
  'template_item_ids', (select jsonb_agg(id) from public.checklist_template_items where code in ('FT-01', 'GEN-01', 'GEN-02'))))::text, false);
select pg_temp.as_super();
select pg_temp.assert((select count(*) = 3 and bool_or(code = 'FT-01' and is_critical) from public.request_items where engagement_id = current_setting('test.py')::uuid)
  and exists (select 1 from public.engagement_folders where engagement_id = current_setting('test.py')::uuid and name = '20 Regulatory'),
  'creating from the library brings its items and folders');

/* prior year: client provides GEN-01, team accepts; GEN-02 is confidential */
select set_config('app.workflow', 'on', false);
update public.engagements set status = 'pre_engagement' where id = current_setting('test.py')::uuid;
insert into public.request_item_files (id, request_item_id, engagement_id, version_no, file_name, mime_type, size_bytes, storage_path, upload_state, uploaded_by, submitted_at)
values ('d4444444-4444-4444-4444-444444444441', pg_temp.item('test.py', 'GEN-01'), current_setting('test.py')::uuid, 1, 'CAC certificate.pdf', 'application/pdf', 10, 'x/1.pdf', 'stored', pg_temp.uid('d.client@co.test'), now()),
       ('d4444444-4444-4444-4444-444444444442', pg_temp.item('test.py', 'GEN-02'), current_setting('test.py')::uuid, 1, 'Secret.pdf', 'application/pdf', 10, 'x/2.pdf', 'stored', pg_temp.uid('d.client@co.test'), now());
update public.request_items set status = 'accepted', current_version = 1 where engagement_id = current_setting('test.py')::uuid and code in ('GEN-01', 'GEN-02');
update public.request_items set is_locked = true where id = pg_temp.item('test.py', 'GEN-02');
select set_config('app.workflow', '', false);

/* annotations */
select pg_temp.act_as('d.lead@kp.test');
insert into public.document_annotations (id, file_id, page, kind, shape, body, created_by, engagement_id) values
  ('d5555555-5555-5555-5555-555555555555', 'd4444444-4444-4444-4444-444444444441', 1, 'tag', '{"x":0.1,"y":0.2}', 'A1/2', auth.uid(), current_setting('test.j')::uuid);
select pg_temp.assert((select engagement_id = current_setting('test.py')::uuid from public.document_annotations), 'the engagement is taken from the document, not the caller');
select pg_temp.expect_error($$insert into public.document_annotations (file_id, kind, shape, created_by, engagement_id) values
  ('d4444444-4444-4444-4444-444444444441', 'note', '{}', auth.uid(), current_setting('test.py')::uuid)$$, 'check constraint', 'a note needs words');
select pg_temp.act_as('d.client@co.test');
select pg_temp.assert((select count(*) = 1 from public.request_item_files where id = 'd4444444-4444-4444-4444-444444444441')
  and (select count(*) = 0 from public.document_annotations), 'the client sees the file but never the marks');
select pg_temp.act_as('d.other@kp.test');
select pg_temp.assert((select count(*) = 0 from public.document_annotations), 'nor do staff off the engagement');
select pg_temp.assert(public.set_annotations_removed(array['d5555555-5555-5555-5555-555555555555'::uuid], true) = 0, 'who cannot clear them either');
select pg_temp.act_as('d.lead@kp.test');
select pg_temp.assert(public.set_annotations_removed(array['d5555555-5555-5555-5555-555555555555'::uuid], true) = 1
  and public.set_annotations_removed(array['d5555555-5555-5555-5555-555555555555'::uuid], false) = 1, 'marks can be reverted and brought back');

/* rollover */
select set_config('test.cy', public.create_dashboard_engagement(jsonb_build_object('client_id', 'd1111111-1111-1111-1111-111111111111',
  'engagement_type_id', current_setting('test.sa'), 'name', 'Current FY2032', 'period_end', '2032-12-31', 'lead_id', pg_temp.uid('d.lead@kp.test'),
  'master_item_ids', (select jsonb_agg(id) from public.master_checklist_items where code in ('GEN-01', 'GEN-03'))))::text, false);
select pg_temp.assert((select count(*) = 1 and min(code) = 'GEN-01' and min(fy) = 2031 from public.prior_year_items(current_setting('test.cy')::uuid)),
  'only accepted, non-confidential items with files are offered');
select pg_temp.assert(public.carry_forward_items(current_setting('test.cy')::uuid, array[pg_temp.item('test.py', 'GEN-01'), pg_temp.item('test.py', 'GEN-02')]) = 1,
  'a confidential item cannot be rolled forward by asking for it directly');
select pg_temp.assert((select status = 'accepted' from public.request_items where id = pg_temp.item('test.cy', 'GEN-01'))
  and (select status = 'requested' from public.request_items where id = pg_temp.item('test.cy', 'GEN-03')), 'the rolled item is satisfied, the rest are still asked for');
select pg_temp.act_as('d.member@kp.test');
select pg_temp.expect_error($$select public.carry_forward_items(current_setting('test.cy')::uuid, '{}')$$, 'not permitted', 'people off the team cannot roll files');

/* someone on the new engagement only can open the carried file, not the rest */
select pg_temp.act_as('d.lead@kp.test');
insert into public.engagement_team (engagement_id, user_id) values (current_setting('test.cy')::uuid, pg_temp.uid('d.other@kp.test'));
select pg_temp.act_as('d.other@kp.test');
select pg_temp.assert((select count(*) = 1 and min(file_name) = 'CAC certificate.pdf' from public.request_item_files where engagement_id = current_setting('test.py')::uuid),
  'a new team member opens the carried file and nothing else from last year');

/* the client-change safeguard */
select pg_temp.act_as('d.lead@kp.test');
select public.change_engagement_client(current_setting('test.cy')::uuid, 'd2222222-2222-2222-2222-222222222222');
select pg_temp.as_super();
select pg_temp.assert((select count(*) = 0 from public.request_item_carried_files where engagement_id = current_setting('test.cy')::uuid)
  and (select status = 'requested' from public.request_items where id = pg_temp.item('test.cy', 'GEN-01')), 'moving to another client drops the carried files and asks again');

/* and the other way round: last year's engagement moves away */
select pg_temp.act_as('d.lead@kp.test');
select public.change_engagement_client(current_setting('test.cy')::uuid, 'd1111111-1111-1111-1111-111111111111');
select pg_temp.assert(public.carry_forward_items(current_setting('test.cy')::uuid, array[pg_temp.item('test.py', 'GEN-01')]) = 1, 'files can be rolled again after moving back');
select public.change_engagement_client(current_setting('test.py')::uuid, 'd2222222-2222-2222-2222-222222222222');
select pg_temp.as_super();
select pg_temp.assert((select count(*) = 0 from public.request_item_carried_files where source_engagement_id = current_setting('test.py')::uuid)
  and (select status = 'requested' from public.request_items where id = pg_temp.item('test.cy', 'GEN-01')), 'files of an engagement that moved to another client leave the later year');

/* after release nothing can be rolled in */
select set_config('app.workflow', 'on', false);
update public.engagements set status = 'pre_engagement' where id = current_setting('test.cy')::uuid;
select set_config('app.workflow', '', false);
select pg_temp.act_as('d.lead@kp.test');
select pg_temp.expect_error($$select public.carry_forward_items(current_setting('test.cy')::uuid, '{}')$$, 'before the list goes', 'rollover closes once the client has the list');
select pg_temp.as_super();
select pg_temp.assert(position('not ri.is_waived' in pg_get_functiondef('public.reminder_digests_due(timestamptz)'::regprocedure)) > 0, 'waived items are left out of client reminders');
