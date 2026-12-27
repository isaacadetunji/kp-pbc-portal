/* Stages, comments and the session lookup. Same session as bridge_tools_test.sql. */
select pg_temp.as_super();
select set_config('test.monday', (date_trunc('week', now() at time zone 'Africa/Lagos')::date + 7)::text, false);
create or replace function pg_temp.st() returns text language sql security definer as $$ select status::text from public.engagements where id = current_setting('test.st')::uuid $$;
create or replace function pg_temp.reminders(p_email text) returns bigint language sql security definer as $$
  select count(*) from public.notifications where user_id = pg_temp.uid(p_email) and type = 'execution_reminder' and engagement_id = current_setting('test.st')::uuid $$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.act_as('d.admin@kp.test');
select set_config('test.st', public.create_engagement_from_checklist(jsonb_build_object('client_id', 'd1111111-1111-1111-1111-111111111111',
  'engagement_type_id', current_setting('test.sa'), 'name', 'Stages FY2041', 'period_end', '2041-12-31', 'lead_id', pg_temp.uid('d.lead@kp.test'),
  'template_item_ids', (select jsonb_agg(id) from public.checklist_template_items where code in ('FT-01', 'GEN-03'))))::text, false);
select pg_temp.assert(pg_temp.st() = 'draft' and public.stage_label('draft') = 'Pre-engagement' and public.stage_label('awaiting_approval') = 'Pre-engagement',
  'a new engagement is in Pre-engagement');
select pg_temp.as_super();
update public.request_items set is_critical = (code = 'FT-01') where engagement_id = current_setting('test.st')::uuid;
insert into public.engagement_client_access (engagement_id, contact_id, invited_by)
select current_setting('test.st')::uuid, id, pg_temp.uid('d.admin@kp.test') from public.client_contacts where email = 'd.client@co.test' on conflict do nothing;
select set_config('app.workflow', 'on', false);
update public.engagements set status = 'pre_engagement', planned_start = public.lagos_today() + 8 where id = current_setting('test.st')::uuid;
select set_config('app.workflow', '', false);
select pg_temp.assert(pg_temp.st() = 'pre_engagement' and public.stage_label('pre_engagement') = 'Pre-execution', 'sent to the client: Pre-execution');

/* reminder */
update public.engagements set planned_start = current_setting('test.monday')::date + 11 where id = current_setting('test.st')::uuid;
select public.run_engagement_stages((current_setting('test.monday') || ' 10:00')::timestamp at time zone 'Africa/Lagos');
select pg_temp.assert(pg_temp.reminders('d.client@co.test') = 0, 'eleven days before: no reminder yet');
select public.run_engagement_stages((current_setting('test.monday')::date + 1 || ' 22:00')::timestamp at time zone 'Africa/Lagos');
select pg_temp.assert(pg_temp.reminders('d.client@co.test') = 0, 'nothing goes out at night');
select public.run_engagement_stages((current_setting('test.monday')::date + 1 || ' 10:00')::timestamp at time zone 'Africa/Lagos');
select public.run_engagement_stages((current_setting('test.monday')::date + 2 || ' 10:00')::timestamp at time zone 'Africa/Lagos');
select pg_temp.assert(pg_temp.reminders('d.client@co.test') = 1 and pg_temp.reminders('d.lead@kp.test') = 1, 'ten days before: the client and the lead are told, once');

/* critical in, date not reached; then the date arrives */
select set_config('app.workflow', 'on', false);
update public.request_items set status = 'accepted' where id = pg_temp.item('test.st', 'FT-01');
select set_config('app.workflow', '', false);
select pg_temp.assert(pg_temp.st() = 'pre_engagement', 'critical items in, but the start date is ahead: still Pre-execution');
update public.engagement_plans set on_hold = true where engagement_id = current_setting('test.st')::uuid;
update public.engagements set planned_start = public.lagos_today() where id = current_setting('test.st')::uuid;
select pg_temp.assert(pg_temp.st() = 'pre_engagement', 'a suspended engagement does not start');
update public.engagement_plans set on_hold = false where engagement_id = current_setting('test.st')::uuid;
select public.run_engagement_stages();
select pg_temp.assert(pg_temp.st() = 'in_progress' and (select fieldwork_started_at is not null from public.engagements where id = current_setting('test.st')::uuid)
  and exists (select 1 from public.status_history where entity_id = current_setting('test.st')::uuid and note like 'Moved automatically:%'), 'the date arrives: Execution, with the reason recorded');
select pg_temp.act_as('d.lead@kp.test');
select public.transition_engagement(current_setting('test.st')::uuid, 'in_progress');
select public.transition_engagement(current_setting('test.st')::uuid, 'pre_engagement');
select pg_temp.as_super();
select public.run_engagement_stages();
select pg_temp.assert(pg_temp.st() = 'pre_engagement', 'moved back by hand: it stays back');
select pg_temp.act_as('d.lead@kp.test');
select public.transition_engagement(current_setting('test.st')::uuid, 'in_progress');
select pg_temp.assert(pg_temp.st() = 'in_progress', 'and can be started again by hand');
select pg_temp.expect_error($$select public.run_engagement_stages()$$, 'permission denied', 'people cannot run the clock');

/* comments */
insert into public.engagement_comments (engagement_id, body) values (current_setting('test.st')::uuid, 'Client asked to move the count to March.');
select pg_temp.assert((select count(*) = 1 and bool_and(author_id = auth.uid()) from public.engagement_comments where engagement_id = current_setting('test.st')::uuid), 'the team comments on an engagement');
select pg_temp.expect_error($$insert into public.engagement_comments (engagement_id, author_id, body) values (current_setting('test.st')::uuid, pg_temp.uid('d.admin@kp.test'), 'x')$$, 'row-level security', 'nobody comments as someone else');
select pg_temp.act_as('d.client@co.test');
select pg_temp.assert((select count(*) = 0 from public.engagement_comments), 'clients never see comments');
select pg_temp.expect_error($$insert into public.engagement_comments (engagement_id, body) values (current_setting('test.st')::uuid, 'x')$$, 'row-level security', 'nor write them');
select pg_temp.act_as('d.other@kp.test');
select pg_temp.assert((select count(*) = 0 from public.engagement_comments where engagement_id = current_setting('test.st')::uuid), 'staff off the engagement see none');

/* session lookup */
select pg_temp.act_as('d.lead@kp.test');
select pg_temp.assert((select x #>> '{profile,id}' = auth.uid()::text and jsonb_array_length(x -> 'unit_ids') > 0 and (x ->> 'mfa_factors') = '0' and x -> 'settings' ? 'stage_labels'
  from (select public.session_context() x) s), 'session lookup describes the caller');
select pg_temp.act_as('d.client@co.test');
select pg_temp.assert((select jsonb_array_length(public.session_context() -> 'units') = 0), 'clients are told nothing about units');
select pg_temp.as_super();
select pg_temp.assert(public.session_context() is null, 'signed out: nothing');
