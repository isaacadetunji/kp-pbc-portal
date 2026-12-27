/* Dashboard tests. Runs after rls_workflow_test.sql in the same session and
   uses its helpers (act_as, as_super, assert, expect_error). */
select pg_temp.as_super();
update public.app_settings set value = public.default_field_permissions() where key = 'engagement_field_permissions';
update public.app_settings set value = public.default_role_permissions() where key = 'role_permissions';
update public.app_settings set value = to_jsonb('{PREFIX}-{YYYY}-{SEQ4}'::text) where key = 'engagement_code_format';
insert into auth.users (email, raw_app_meta_data, raw_user_meta_data) values
  ('d.super@kp.test',   '{"app_role":"super_admin"}', '{"full_name":"Dash Super"}'),
  ('d.admin@kp.test',   '{"app_role":"admin"}', '{"full_name":"Dash Admin"}'),
  ('d.partner@kp.test', '{"app_role":"staff"}', '{"full_name":"Dash Partner"}'),
  ('d.manager@kp.test', '{"app_role":"staff"}', '{"full_name":"Dash Manager"}'),
  ('d.lead@kp.test',    '{"app_role":"staff"}', '{"full_name":"Dash Lead"}'),
  ('d.member@kp.test',  '{"app_role":"staff"}', '{"full_name":"Dash Member"}'),
  ('d.eqcr@kp.test',    '{"app_role":"staff"}', '{"full_name":"Dash Eqcr"}'),
  ('d.other@kp.test',   '{"app_role":"staff"}', '{"full_name":"Dash Other"}'),
  ('d.client@co.test',  '{}', '{"full_name":"Dash Client"}');
create or replace function pg_temp.uid(p_email text) returns uuid language sql security definer as $$ select id from auth.users where email = p_email $$;
grant execute on all functions in schema pg_temp to authenticated;
insert into public.clients (id, external_id, name) values ('d1111111-1111-1111-1111-111111111111', 'D-1', 'Dash Foods Plc');
insert into public.client_contacts (client_id, full_name, email) values ('d1111111-1111-1111-1111-111111111111', 'Dash Client', 'd.client@co.test');
select set_config('test.aud', (select id::text from public.units where code = 'AUD'), false),
       set_config('test.tax', (select id::text from public.units where code = 'TAX'), false),
       set_config('test.sa', (select id::text from public.engagement_types where code = 'SA'), false);

/* units */
select pg_temp.assert((select count(*) = 8 from public.profile_units pu join public.profiles p on p.id = pu.user_id
  where p.email::text like 'd.%@kp.test' and pu.unit_id = current_setting('test.aud')::uuid), 'new firm users join the only active unit');
select pg_temp.assert(not exists (select 1 from public.profile_units where user_id = pg_temp.uid('d.client@co.test')), 'client users never get a unit');
select pg_temp.act_as('d.admin@kp.test');
select public.set_staff_profile(pg_temp.uid('d.partner@kp.test'), 'partner', array[current_setting('test.aud')::uuid]);
select public.set_staff_profile(pg_temp.uid('d.manager@kp.test'), 'manager', array[current_setting('test.aud')::uuid]);
select pg_temp.expect_error($$select public.set_staff_profile(pg_temp.uid('d.other@kp.test'), 'manager', array[current_setting('test.tax')::uuid])$$,
  'units you belong to', 'an admin cannot hand out a unit they are not in');
select pg_temp.act_as('d.lead@kp.test');
select pg_temp.expect_error($$select public.set_staff_profile(auth.uid(), 'partner', array[current_setting('test.aud')::uuid])$$,
  'only an admin', 'staff cannot promote themselves');
select pg_temp.expect_error($$insert into public.profile_units (user_id, unit_id) values (auth.uid(), current_setting('test.tax')::uuid)$$,
  'permission denied', 'staff cannot add themselves to a unit');

/* allocation: admin writes, partner and manager read, others see nothing */
select pg_temp.act_as('d.admin@kp.test');
select public.save_client_allocation('d1111111-1111-1111-1111-111111111111', current_setting('test.aud')::uuid, 2026, jsonb_build_object(
  'partner_id', pg_temp.uid('d.partner@kp.test'), 'manager_id', pg_temp.uid('d.manager@kp.test'), 'lead_id', pg_temp.uid('d.lead@kp.test'),
  'member_ids', jsonb_build_array(pg_temp.uid('d.member@kp.test')), 'fee', 42000000, 'quarter', 1, 'is_pie', true, 'affiliate_location', 'Mauritius'));
select pg_temp.assert((select is_pie and affiliate_location = 'Mauritius' from public.clients where name = 'Dash Foods Plc'), 'allocation saves the PIE flag and location');
select pg_temp.expect_error($$select public.save_client_allocation('d1111111-1111-1111-1111-111111111111', current_setting('test.aud')::uuid, 2026,
  jsonb_build_object('partner_id', pg_temp.uid('d.lead@kp.test'), 'lead_id', pg_temp.uid('d.lead@kp.test')))$$, 'only one role', 'one person cannot hold two roles');
select pg_temp.act_as('d.manager@kp.test');
select pg_temp.assert((select count(*) = 1 from public.client_allocations), 'a manager reads the allocation');
select pg_temp.expect_error($$select public.save_client_allocation('d1111111-1111-1111-1111-111111111111', current_setting('test.aud')::uuid, 2026, '{}')$$,
  'only an admin', 'a manager cannot change the allocation');
select pg_temp.act_as('d.member@kp.test');
select pg_temp.assert((select count(*) = 0 from public.client_allocations), 'a team member cannot read fees in the allocation');
select pg_temp.act_as('d.client@co.test');
select pg_temp.assert((select count(*) = 0 from public.client_allocations) and (select count(*) = 0 from public.units), 'a client sees no planning data');

/* proposals */
select pg_temp.act_as('d.admin@kp.test');
select set_config('test.prop', public.save_proposal(null, jsonb_build_object('unit_id', current_setting('test.aud'), 'entity_name', 'Moni Dash Ltd',
  'manager_id', pg_temp.uid('d.other@kp.test'), 'target_fee', 34000000))::text, false);
select pg_temp.act_as('d.member@kp.test');
select pg_temp.assert((select count(*) = 0 from public.proposals), 'a team member cannot see the pipeline');
select pg_temp.act_as('d.other@kp.test');
select pg_temp.assert((select count(*) = 1 from public.proposals), 'the allocated person sees their prospect');
select pg_temp.expect_error($$select public.save_proposal(current_setting('test.prop')::uuid, jsonb_build_object('manager_id', pg_temp.uid('d.lead@kp.test')))$$,
  'only an admin', 'the allocated person cannot reallocate it');
select public.save_proposal(current_setting('test.prop')::uuid, jsonb_build_object('stage_id', (select id from public.proposal_stages where name = 'Engaged')));
select pg_temp.assert((select c.name = 'Moni Dash Ltd' and c.source = 'manual' from public.proposals p join public.clients c on c.id = p.client_id
  where p.id = current_setting('test.prop')::uuid), 'reaching Engaged carries the prospect over to a live client');

/* leave and availability */
select pg_temp.act_as('d.member@kp.test');
insert into public.staff_leave (user_id, starts_on, ends_on) values (auth.uid(), '2027-01-20', '2027-01-24');
select pg_temp.expect_error($$insert into public.staff_leave (user_id, starts_on, ends_on) values (auth.uid(), '2027-01-24', '2027-01-30')$$, 'overlap', 'overlapping leave is refused');
select pg_temp.expect_error($$insert into public.staff_leave (user_id, starts_on, ends_on) values (pg_temp.uid('d.lead@kp.test'), '2027-02-01', '2027-02-02')$$,
  'row-level security', 'staff cannot enter leave for someone else');
select pg_temp.act_as('d.lead@kp.test');
select pg_temp.assert((select leave_from = '2027-01-20' from public.staff_availability(current_setting('test.aud')::uuid, '2027-01-14', '2027-02-28')
  where user_id = pg_temp.uid('d.member@kp.test')), 'availability shows leave inside the engagement dates');
select pg_temp.assert((select leave_from is null from public.staff_availability(current_setting('test.aud')::uuid, '2027-01-25', '2027-02-28')
  where user_id = pg_temp.uid('d.member@kp.test')), 'and nothing outside them');

/* create flow */
select set_config('test.d_eng', public.create_dashboard_engagement(jsonb_build_object(
  'client_id', 'd1111111-1111-1111-1111-111111111111', 'engagement_type_id', current_setting('test.sa'), 'name', 'Year-end audit FY2026',
  'period_start', '2026-01-01', 'period_end', '2026-12-31', 'lead_id', pg_temp.uid('d.lead@kp.test'),
  'team', jsonb_build_array(jsonb_build_object('user_id', pg_temp.uid('d.partner@kp.test'), 'team_role', 'partner'),
                            jsonb_build_object('user_id', pg_temp.uid('d.manager@kp.test'), 'team_role', 'manager'),
                            jsonb_build_object('user_id', pg_temp.uid('d.member@kp.test'), 'team_role', 'member')),
  'planned_start', '2027-01-14', 'planned_end', '2027-02-28', 'fee', 42000000, 'eqcr_id', pg_temp.uid('d.eqcr@kp.test')))::text, false);
select pg_temp.assert((select fee = 42000000 and planned_end = '2027-02-28' and qc_status = 'pending' from public.engagement_plans
  where engagement_id = current_setting('test.d_eng')::uuid), 'the plan is saved with the engagement');
select pg_temp.expect_error($$select public.create_dashboard_engagement(jsonb_build_object('client_id', 'd1111111-1111-1111-1111-111111111111',
  'engagement_type_id', current_setting('test.sa'), 'name', 'Copy', 'period_end', '2026-12-31', 'lead_id', pg_temp.uid('d.lead@kp.test')))$$,
  'already has an engagement', 'the same client, type and period cannot be created twice');
select pg_temp.act_as('d.admin@kp.test');
select pg_temp.assert((select engagement_id = current_setting('test.d_eng')::uuid from public.client_allocations where year = 2026
  and client_id = 'd1111111-1111-1111-1111-111111111111'), 'the allocation links to the engagement');

/* clients never see the plan */
select pg_temp.act_as('d.client@co.test');
select pg_temp.assert((select count(*) = 1 from public.engagements) and (select count(*) = 0 from public.engagement_plans),
  'a client sees the engagement but never fees, comments or QC status');
select pg_temp.assert((select bool_and(fee is null and status_comment is null) from public.v_engagement_register), 'and the register exposes none of it');
select pg_temp.act_as('d.eqcr@kp.test');
select pg_temp.assert((select count(*) = 1 from public.engagements where id = current_setting('test.d_eng')::uuid), 'the EQCR reviewer can open the engagement');
select pg_temp.expect_error($$select public.update_engagement_plan(current_setting('test.d_eng')::uuid, '{"fee": 1}')$$, 'cannot change', 'but not change it');
select pg_temp.act_as('d.other@kp.test');
select pg_temp.assert((select count(*) = 0 from public.engagements where id = current_setting('test.d_eng')::uuid)
  and (select count(*) = 0 from public.engagement_plans), 'staff off the team see neither');

/* field permissions */
select pg_temp.act_as('d.member@kp.test');
select public.update_engagement_plan(current_setting('test.d_eng')::uuid, '{"fee_status": "invoiced", "file_status": "draft"}');
select pg_temp.expect_error($$select public.update_engagement_plan(current_setting('test.d_eng')::uuid, '{"qc_status": "cleared"}')$$, 'cannot change', 'a member cannot clear QC');
select pg_temp.expect_error($$select public.update_engagement_plan(current_setting('test.d_eng')::uuid, '{"on_hold": true}')$$, 'cannot change', 'a member cannot suspend the engagement');
select pg_temp.expect_error($$update public.engagement_plans set fee = 1$$, 'permission denied', 'the plan cannot be written directly');
select pg_temp.expect_error($$update public.engagements set locked_at = now()$$, 'permission denied', 'nor can the lock');
select pg_temp.act_as('d.lead@kp.test');
select public.update_engagement_plan(current_setting('test.d_eng')::uuid, '{"qc_status": "in_review"}');
select pg_temp.expect_error($$select public.update_engagement_plan(current_setting('test.d_eng')::uuid, '{"planned_end": "2027-01-01"}')$$, 'before the start', 'dates must be in order');

/* names, transfers, delete */
select pg_temp.expect_error($$update public.engagements set name = 'Renamed' where id = current_setting('test.d_eng')::uuid$$, 'name is locked', 'the name cannot be changed in Bridge');
select pg_temp.expect_error($$select public.set_engagement_role(current_setting('test.d_eng')::uuid, pg_temp.uid('d.other@kp.test'), 'manager')$$, 'admin approval', 'a lead cannot change the manager');
select pg_temp.expect_error($$select public.set_engagement_role(current_setting('test.d_eng')::uuid, pg_temp.uid('d.partner@kp.test'), 'member')$$, 'admin approval', 'nor demote the partner');
select pg_temp.expect_error($$insert into public.engagement_team (engagement_id, user_id) values (current_setting('test.d_eng')::uuid, pg_temp.uid('d.eqcr@kp.test'))$$,
  'independent', 'the EQCR reviewer cannot join the team');
select pg_temp.assert(public.request_engagement_change(current_setting('test.d_eng')::uuid, 'rename', '{"name": "Group audit FY2026"}', 'Scope covers the group') = 'pending',
  'a lead''s rename waits for approval');
select pg_temp.assert(public.request_engagement_change(current_setting('test.d_eng')::uuid, 'transfer_manager',
  jsonb_build_object('user_id', pg_temp.uid('d.other@kp.test')), 'Rotation') = 'pending', 'so does a manager transfer');
select pg_temp.expect_error($$select public.decide_engagement_change((select id from public.engagement_change_requests where kind = 'rename'), true)$$, 'only an admin', 'the requester cannot approve it');
select pg_temp.act_as('d.admin@kp.test');
select public.decide_engagement_change((select id from public.engagement_change_requests where kind = 'rename'), true);
select public.decide_engagement_change((select id from public.engagement_change_requests where kind = 'transfer_manager'), true);
select pg_temp.assert((select name = 'Group audit FY2026' from public.engagements where id = current_setting('test.d_eng')::uuid), 'approval renames it');
select pg_temp.assert((select team_role::text = 'manager' from public.engagement_team where engagement_id = current_setting('test.d_eng')::uuid
  and user_id = pg_temp.uid('d.other@kp.test')), 'and transfers the manager');
select pg_temp.expect_error($$select public.set_engagement_lock(current_setting('test.d_eng')::uuid, true)$$, 'complete the engagement', 'only completed engagements lock');

/* lock */
select pg_temp.as_super();
select set_config('app.workflow', 'on', false);
update public.engagements set status = 'completed' where id = current_setting('test.d_eng')::uuid;
select set_config('app.workflow', '', false);
select pg_temp.act_as('d.lead@kp.test');
select pg_temp.expect_error($$select public.set_engagement_lock(current_setting('test.d_eng')::uuid, true)$$, 'only an admin', 'a lead cannot lock');
select pg_temp.act_as('d.admin@kp.test');
select public.set_engagement_lock(current_setting('test.d_eng')::uuid, true);
select pg_temp.expect_error($$select public.update_engagement_plan(current_setting('test.d_eng')::uuid, '{"fee": 1}')$$, 'cannot change', 'a locked plan cannot change, even by an admin');
select pg_temp.act_as('d.lead@kp.test');
select pg_temp.expect_error($$select public.transition_engagement(current_setting('test.d_eng')::uuid, 'in_progress')$$, 'locked', 'a locked engagement cannot be reopened');
select pg_temp.expect_error($$insert into public.engagement_events (engagement_id, title, kind, starts_on) values (current_setting('test.d_eng')::uuid, 'x', 'meeting', '2027-01-01')$$,
  'locked', 'nothing can be added to a locked engagement');
select pg_temp.act_as('d.admin@kp.test');
select public.set_engagement_lock(current_setting('test.d_eng')::uuid, false);

/* rollover */
select pg_temp.as_super();
select set_config('app.workflow', 'on', false);
update public.engagements set status = 'in_progress', planned_start = '2025-02-01' where id = current_setting('test.d_eng')::uuid;
select set_config('app.workflow', '', false);
select pg_temp.assert((select rolled_over and work_year = extract(year from public.lagos_today()) and fy = 2026 from public.v_engagement_register
  where id = current_setting('test.d_eng')::uuid), 'unfinished work rolls into the current period and keeps its financial year');

/* unit gate */
insert into public.profile_units (user_id, unit_id) select pg_temp.uid('d.super@kp.test'), current_setting('test.tax')::uuid;
select pg_temp.act_as('d.super@kp.test');
select pg_temp.expect_error($$select public.set_staff_profile(pg_temp.uid('d.lead@kp.test'), 'team_lead', array[current_setting('test.tax')::uuid])$$,
  'live engagement', 'a unit cannot be removed while the person is on its live engagements');
select public.set_staff_profile(pg_temp.uid('admin@kp.test'), null, array[current_setting('test.tax')::uuid]);
select pg_temp.act_as('admin@kp.test');
select pg_temp.assert((select count(*) = 0 from public.engagements), 'an admin outside the unit sees none of its engagements');

/* delete with approval */
select pg_temp.act_as('d.lead@kp.test');
select pg_temp.assert(public.request_engagement_change(current_setting('test.d_eng')::uuid, 'delete', '{}', 'Created in error') = 'pending', 'delete needs approval');
select pg_temp.act_as('d.admin@kp.test');
select public.decide_engagement_change((select id from public.engagement_change_requests where kind = 'delete'), true);
select pg_temp.assert((select count(*) = 0 from public.engagements where id = current_setting('test.d_eng')::uuid), 'a deleted engagement disappears for the firm');
select pg_temp.act_as('d.client@co.test');
select pg_temp.assert((select count(*) = 0 from public.engagements), 'and for the client');
select pg_temp.as_super();
select pg_temp.assert((select deleted_at is not null from public.engagements where id = current_setting('test.d_eng')::uuid), 'but the record is kept');
