/* Job allocation tests. Same session as dashboard_test.sql: uses its users and helpers. */
select pg_temp.act_as('d.admin@kp.test');
select set_config('test.j', public.create_dashboard_engagement(jsonb_build_object(
  'client_id', 'd1111111-1111-1111-1111-111111111111', 'engagement_type_id', current_setting('test.sa'), 'name', 'Jobs FY2027',
  'period_end', '2027-12-31', 'lead_id', pg_temp.uid('d.lead@kp.test'),
  'team', jsonb_build_array(jsonb_build_object('user_id', pg_temp.uid('d.partner@kp.test'), 'team_role', 'partner'),
                            jsonb_build_object('user_id', pg_temp.uid('d.manager@kp.test'), 'team_role', 'manager'),
                            jsonb_build_object('user_id', pg_temp.uid('d.member@kp.test'), 'team_role', 'member')),
  'planned_start', '2028-01-10', 'planned_end', '2028-02-25', 'eqcr_id', pg_temp.uid('d.eqcr@kp.test')))::text, false);
select pg_temp.as_super();
create or replace function pg_temp.act(p_code text) returns uuid language sql security definer as $$
  select id from public.job_activities where engagement_id = current_setting('test.j')::uuid and code = p_code $$;
create or replace function pg_temp.rev(p_code text) returns text language sql security definer as $$
  select string_agg(level || ':' || status, ' ' order by position) from public.job_reviews where activity_id = pg_temp.act(p_code) $$;
create or replace function pg_temp.told(p_email text, p_type text, p_code text) returns bigint language sql security definer as $$
  select count(*) from public.notifications where user_id = pg_temp.uid(p_email) and type = p_type and title like '%' || p_code || '%' $$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.assert((select count(*) = 30 and bool_and(not is_active) from public.job_activities where engagement_id = current_setting('test.j')::uuid),
  'a new engagement gets the template activities, none in scope yet');

/* allocation */
select pg_temp.act_as('d.member@kp.test');
select pg_temp.expect_error($$select public.save_job_activity(pg_temp.act('EXE-09'), '{"is_active": true}')$$, 'only the team lead', 'a member cannot allocate work');
select pg_temp.expect_error($$update public.job_activities set status = 'complete'$$, 'permission denied', 'nor write activities directly');
select pg_temp.act_as('d.lead@kp.test');
select pg_temp.expect_error($$select public.save_job_activity(pg_temp.act('EXE-09'), jsonb_build_object('is_active', true, 'starts_on', '2027-12-01'))$$,
  'inside the engagement', 'days must fall inside the engagement');
select pg_temp.expect_error($$select public.save_job_activity(pg_temp.act('EXE-09'), jsonb_build_object('owner_id', pg_temp.uid('d.eqcr@kp.test')))$$,
  'engagement team', 'owners come from the engagement team');
select public.save_job_activity(pg_temp.act('EXE-09'), jsonb_build_object('is_active', true, 'owner_id', pg_temp.uid('d.member@kp.test'), 'planned_hours', 16,
  'starts_on', '2028-01-17', 'ends_on', '2028-01-19'));
select pg_temp.assert(pg_temp.told('d.member@kp.test', 'job_assigned', 'EXE-09') = 1, 'the owner is told');
select pg_temp.act_as('d.other@kp.test');
select pg_temp.assert((select count(*) = 0 from public.job_activities where engagement_id = current_setting('test.j')::uuid), 'staff off the engagement see no jobs');
select pg_temp.act_as('d.client@co.test');
select pg_temp.assert((select count(*) = 0 from public.job_activities) and (select count(*) = 0 from public.activity_templates), 'clients see no jobs');

/* owner completes; four levels in order; return goes back to the same level */
select pg_temp.act_as('d.member@kp.test');
select public.work_job_activity(pg_temp.act('EXE-09'), 'log', 6);
select public.work_job_activity(pg_temp.act('EXE-09'), 'complete', 14.5);
select pg_temp.assert(pg_temp.rev('EXE-09') = 'lead:current manager:waiting eqcr:waiting partner:waiting', 'review starts with the team lead');
select pg_temp.assert(pg_temp.told('d.lead@kp.test', 'job_review_due', 'EXE-09') = 1, 'the team lead is told it is their turn');
select pg_temp.expect_error($$select public.review_job_activity(pg_temp.act('EXE-09'), true)$$, 'belongs to the team lead', 'the owner cannot approve');
select pg_temp.act_as('d.partner@kp.test');
select pg_temp.expect_error($$select public.review_job_activity(pg_temp.act('EXE-09'), true)$$, 'belongs to the team lead', 'the partner cannot jump the queue');
select pg_temp.act_as('d.lead@kp.test');
select public.review_job_activity(pg_temp.act('EXE-09'), true);
select pg_temp.act_as('d.manager@kp.test');
select pg_temp.expect_error($$select public.review_job_activity(pg_temp.act('EXE-09'), false)$$, 'what needs to change', 'returning needs a note');
select public.review_job_activity(pg_temp.act('EXE-09'), false, 'Extend the cut-off test');
select pg_temp.assert(pg_temp.told('d.member@kp.test', 'job_returned', 'EXE-09') = 1, 'the owner is told it came back');
select pg_temp.act_as('d.member@kp.test');
select public.work_job_activity(pg_temp.act('EXE-09'), 'complete');
select pg_temp.assert(pg_temp.rev('EXE-09') = 'lead:approved manager:current eqcr:waiting partner:waiting', 'resubmitted work returns to the level that sent it back');
select pg_temp.act_as('d.manager@kp.test'); select public.review_job_activity(pg_temp.act('EXE-09'), true);
select pg_temp.act_as('d.eqcr@kp.test');    select public.review_job_activity(pg_temp.act('EXE-09'), true);
select pg_temp.act_as('d.partner@kp.test'); select public.review_job_activity(pg_temp.act('EXE-09'), true);
select pg_temp.assert((select status = 'complete' and actual_hours = 14.5 from public.job_activities where id = pg_temp.act('EXE-09')), 'signed off after all four levels, hours kept');

/* review starts above the person who did the work */
select pg_temp.act_as('d.lead@kp.test');
select public.save_job_activity(pg_temp.act('EXE-01'), jsonb_build_object('is_active', true, 'owner_id', auth.uid(), 'starts_on', '2028-01-20', 'ends_on', '2028-01-20'));
select public.work_job_activity(pg_temp.act('EXE-01'), 'complete');
select pg_temp.assert(pg_temp.rev('EXE-01') = 'manager:current', 'a team lead''s own work starts at the manager');

/* the clock. 19 Jan 2028 is a Wednesday; Lagos is UTC+1. */
select public.save_job_activity(pg_temp.act('EXE-02'), jsonb_build_object('is_active', true, 'owner_id', pg_temp.uid('d.member@kp.test'), 'starts_on', '2028-01-18', 'ends_on', '2028-01-19'));
select pg_temp.expect_error($$select public.run_job_timeline()$$, 'permission denied', 'people cannot run the clock');
select pg_temp.as_super();
select public.run_job_timeline('2028-01-19 15:00+01');
select pg_temp.assert(pg_temp.rev('EXE-02') is null, 'nothing moves before the notify time');
select public.run_job_timeline('2028-01-19 16:30+01');
select pg_temp.assert(pg_temp.rev('EXE-02') = 'lead:current manager:waiting', 'at 16:30 on the last day the work moves to review by itself');
select public.run_job_timeline('2028-01-19 17:00+01');
select pg_temp.assert(pg_temp.told('d.lead@kp.test', 'job_review_due', 'EXE-02') = 1, 'running again does not repeat the alert');
select public.run_job_timeline('2028-01-22 11:00+01');
select pg_temp.assert(pg_temp.told('d.lead@kp.test', 'job_review_late', 'EXE-02') = 0, 'silent on a Saturday');
select pg_temp.assert(public.add_weekday_hours('2028-01-21 16:30+01', 48) = '2028-01-25 16:30+01', 'the 48 hour window skips the weekend');
select public.run_job_timeline('2028-01-24 09:00+01');
select pg_temp.assert(pg_temp.told('d.lead@kp.test', 'job_review_late', 'EXE-02') = 1 and pg_temp.told('d.manager@kp.test', 'job_review_next', 'EXE-02') = 1,
  'after the window the reviewer is reminded and the next level is warned');
select pg_temp.assert(pg_temp.rev('EXE-02') = 'lead:current manager:waiting', 'but nothing is ever approved automatically');

/* a level nobody holds is recorded as skipped, never silently dropped */
delete from public.engagement_team where engagement_id = current_setting('test.j')::uuid and team_role::text = 'manager';
select pg_temp.act_as('d.lead@kp.test');
select public.review_job_activity(pg_temp.act('EXE-02'), true);
select pg_temp.assert((select status = 'skipped' and note = 'No manager on this engagement' from public.job_reviews where activity_id = pg_temp.act('EXE-02') and level = 'manager'),
  'a missing reviewer is shown as skipped with the reason');

/* EQCR sees the job, and the always-on e-mail rule */
select pg_temp.act_as('d.eqcr@kp.test');
select pg_temp.assert((select count(*) > 0 from public.job_activities where engagement_id = current_setting('test.j')::uuid), 'the EQCR reviewer sees the job');
select pg_temp.as_super();
update public.engagement_notification_settings set team_instant = false where engagement_id = current_setting('test.j')::uuid;
select pg_temp.assert((select bool_and(deliver) from public.email_dispatch_queue(2000) where type = 'job_review_due' and email = 'd.lead@kp.test' and engagement_id = current_setting('test.j')::uuid),
  'a review due to you is e-mailed even with instant e-mails off');
select pg_temp.assert((select bool_and(not deliver) from public.email_dispatch_queue(2000) where type = 'job_assigned' and engagement_id = current_setting('test.j')::uuid),
  'other alerts respect the switch');

/* notification matrix */
select pg_temp.assert((select count(*) = 2 from public.role_recipients(current_setting('test.j')::uuid, 'submissions')), 'client uploads reach the lead and member only');
select pg_temp.assert((select count(*) = 4 from public.role_recipients(current_setting('test.j')::uuid, 'events')), 'meetings reach everyone, EQCR included');
update public.engagement_notification_settings set role_matrix = '{"submissions": {"partner": true}}' where engagement_id = current_setting('test.j')::uuid;
select pg_temp.assert((select count(*) = 3 from public.role_recipients(current_setting('test.j')::uuid, 'submissions')), 'an engagement can switch a role on');

/* calendar feed */
update public.profiles set calendar_feed_token = 'dash-lead-token-1' where email = 'd.lead@kp.test';
update public.job_reviews set status = 'current' where activity_id = pg_temp.act('EXE-02') and level = 'lead';
select pg_temp.assert((select count(*) filter (where uid like 'review-%') >= 1 from public.calendar_feed('dash-lead-token-1')), 'reviews due appear in the personal calendar feed');
