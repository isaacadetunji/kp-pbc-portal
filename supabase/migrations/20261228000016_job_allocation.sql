/* =============================================================================
   0016  Job allocation, timeline and reviews

     1. Activity templates per unit and phase, with four review levels
     2. Job activities copied into every engagement; owner, hours, days
     3. Reviews: team lead, manager, EQCR, partner, in that order, starting
        above whoever did the work
     4. run_job_timeline(): the clock. Opens reviews when a planned day closes,
        reminds late reviewers and warns about document due dates. It never
        approves anything on a person's behalf.
     5. Notification matrix by role, firm default and per engagement
     6. Personal calendar feed includes activities and reviews
   ============================================================================= */
set client_min_messages = warning;

insert into public.app_settings (key, value) values
  ('job_settings', '{"notify_time": "16:30", "review_window_hours": 48, "review_gap_hours": 0, "work_start": "08:00",
                     "work_end": "17:00", "auto_advance": true, "require_actual_hours": false}'),
  ('notification_matrix', '{"submissions": {"member": true, "lead": true, "manager": false, "eqcr": false, "partner": false},
                            "comments":    {"member": true, "lead": true, "manager": false, "eqcr": false, "partner": false},
                            "events":      {"member": true, "lead": true, "manager": true,  "eqcr": true,  "partner": true}}')
on conflict (key) do nothing;

/* ---------------------------------------------------------------------------
   1. Templates
   --------------------------------------------------------------------------- */
create type public.job_phase as enum ('planning', 'execution', 'finalisation');

create table public.activity_templates (
  id              uuid primary key default gen_random_uuid(),
  unit_id         uuid not null references public.units (id),
  phase           public.job_phase not null,
  code            text not null check (code ~ '^[A-Z0-9]{2,6}-[0-9]{1,3}$'),
  title           text not null check (length(trim(title)) between 3 and 200),
  default_hours   numeric(6,1) check (default_hours is null or default_hours > 0),
  review_lead     boolean not null default true,
  review_manager  boolean not null default true,
  review_eqcr     boolean not null default false,
  review_partner  boolean not null default true,
  is_active       boolean not null default true,
  sort_order      int not null default 0,
  unique (unit_id, code)
);

insert into public.activity_templates (unit_id, phase, code, title, default_hours, review_lead, review_manager, review_eqcr, review_partner, sort_order)
select u.id, x.phase::public.job_phase, x.code, x.title, x.hours, x.l, x.m, x.e, x.p, x.ord * 10
from public.units u cross join (values
  ('planning', 'PLN-01', 'Acceptance and continuance, independence confirmations', 4, true, true, false, true, 1),
  ('planning', 'PLN-02', 'Engagement letter and terms', 2, true, true, false, true, 2),
  ('planning', 'PLN-03', 'Understanding the entity and its environment', 8, true, true, false, false, 3),
  ('planning', 'PLN-04', 'Understanding internal control and walkthroughs', 12, true, true, false, false, 4),
  ('planning', 'PLN-05', 'Preliminary analytical review', 6, true, true, false, false, 5),
  ('planning', 'PLN-06', 'Materiality', 3, true, true, true, true, 6),
  ('planning', 'PLN-07', 'Risk assessment and response', 8, true, true, true, true, 7),
  ('planning', 'PLN-08', 'Planning memorandum and team briefing', 6, true, true, true, true, 8),
  ('execution', 'EXE-01', 'Cash and bank', 6, true, true, false, false, 11),
  ('execution', 'EXE-02', 'Trade and other receivables', 10, true, true, false, false, 12),
  ('execution', 'EXE-03', 'Inventories', 12, true, true, false, false, 13),
  ('execution', 'EXE-04', 'Property, plant and equipment', 10, true, true, false, false, 14),
  ('execution', 'EXE-05', 'Trade and other payables', 8, true, true, false, false, 15),
  ('execution', 'EXE-06', 'Borrowings and finance costs', 6, true, true, false, false, 16),
  ('execution', 'EXE-07', 'Taxation', 8, true, true, false, false, 17),
  ('execution', 'EXE-08', 'Equity and reserves', 4, true, true, false, false, 18),
  ('execution', 'EXE-09', 'Revenue', 16, true, true, true, true, 19),
  ('execution', 'EXE-10', 'Cost of sales and operating expenses', 12, true, true, false, false, 20),
  ('execution', 'EXE-11', 'Payroll', 8, true, true, false, false, 21),
  ('execution', 'EXE-12', 'Journal entry testing', 6, true, true, false, true, 22),
  ('execution', 'EXE-13', 'Related parties', 4, true, true, true, true, 23),
  ('execution', 'EXE-14', 'Accounting estimates', 8, true, true, true, true, 24),
  ('finalisation', 'FIN-01', 'Subsequent events', 4, true, true, true, true, 31),
  ('finalisation', 'FIN-02', 'Going concern', 4, true, true, true, true, 32),
  ('finalisation', 'FIN-03', 'Final analytical review', 4, true, true, false, false, 33),
  ('finalisation', 'FIN-04', 'Summary of misstatements', 3, true, true, true, true, 34),
  ('finalisation', 'FIN-05', 'Financial statements and disclosure review', 10, true, true, true, true, 35),
  ('finalisation', 'FIN-06', 'Written representations', 2, true, true, false, true, 36),
  ('finalisation', 'FIN-07', 'Management letter', 6, true, true, false, true, 37),
  ('finalisation', 'FIN-08', 'Completion memorandum and audit report', 6, true, true, true, true, 38)
) x(phase, code, title, hours, l, m, e, p, ord)
where u.code = 'AUD';

/* ---------------------------------------------------------------------------
   2. Activities and reviews on an engagement
   --------------------------------------------------------------------------- */
create table public.job_activities (
  id              uuid primary key default gen_random_uuid(),
  engagement_id   uuid not null references public.engagements (id) on delete cascade,
  template_id     uuid references public.activity_templates (id) on delete set null,
  phase           public.job_phase not null,
  code            text not null,
  title           text not null check (length(trim(title)) between 3 and 200),
  levels          text[] not null default '{}',
  is_active       boolean not null default false,
  owner_id        uuid references public.profiles (id) on delete set null,
  planned_hours   numeric(6,1) check (planned_hours is null or planned_hours > 0),
  actual_hours    numeric(6,1) check (actual_hours is null or actual_hours >= 0),
  starts_on       date,
  ends_on         date,
  status          text not null default 'not_started' check (status in ('not_started', 'in_progress', 'in_review', 'returned', 'complete')),
  submitted_at    timestamptz,
  auto_opened_at  timestamptz,
  completed_at    timestamptz,
  sort_order      int not null default 0,
  updated_at      timestamptz not null default now(),
  unique (engagement_id, code),
  check (starts_on is null or ends_on is null or starts_on <= ends_on),
  check (levels <@ array['lead', 'manager', 'eqcr', 'partner'])
);
create index job_activities_owner_idx on public.job_activities (owner_id, status) where is_active;
create index job_activities_due_idx on public.job_activities (ends_on) where is_active and status in ('not_started', 'in_progress');
create trigger job_activities_updated_at before update on public.job_activities for each row execute function public.tg_set_updated_at();

create table public.job_reviews (
  activity_id    uuid not null references public.job_activities (id) on delete cascade,
  engagement_id  uuid not null references public.engagements (id) on delete cascade,
  level          text not null check (level in ('lead', 'manager', 'eqcr', 'partner')),
  position       smallint not null,
  status         text not null default 'waiting' check (status in ('waiting', 'current', 'approved', 'returned', 'skipped')),
  reviewer_id    uuid references public.profiles (id) on delete set null,
  opened_at      timestamptz,
  due_at         timestamptz,
  notified_at    timestamptz,
  nudged_at      timestamptz,
  decided_at     timestamptz,
  note           text,
  primary key (activity_id, level)
);
create index job_reviews_open_idx on public.job_reviews (engagement_id) where status = 'current';

create or replace function public.job_setting(p_key text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(public.setting('job_settings') ->> p_key,
    ('{"notify_time": "16:30", "review_window_hours": 48, "review_gap_hours": 0, "work_start": "08:00", "work_end": "17:00",
       "auto_advance": true, "require_actual_hours": false}'::jsonb) ->> p_key)
$$;

/* Whoever holds a review level on the engagement right now. */
create or replace function public.job_level_holder(p_engagement_id uuid, p_level text)
returns uuid language sql stable security definer set search_path = public as $$
  select case when p_level = 'eqcr'
    then (select eqcr_id from public.engagement_plans where engagement_id = p_engagement_id)
    else (select user_id from public.engagement_team where engagement_id = p_engagement_id and team_role::text = p_level) end
$$;

create or replace function public.job_level_label(p_level text)
returns text language sql immutable as $$
  select case p_level when 'lead' then 'team lead' when 'eqcr' then 'EQCR' else p_level end
$$;

create or replace function public.can_view_jobs(p_engagement_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_engagement_member(p_engagement_id) and (
    public.is_engagement_team(p_engagement_id) or public.is_engagement_eqcr(p_engagement_id)
    or public.can_view_planning((select unit_id from public.engagements where id = p_engagement_id)))
$$;
create or replace function public.can_plan_jobs(p_engagement_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.engagements e where e.id = p_engagement_id and e.locked_at is null and e.deleted_at is null
    and (public.can_manage_engagement(e.id) or public.can_manage_planning(e.unit_id)))
$$;

/* Copy template activities that the engagement does not have yet. */
create or replace function public.copy_job_templates(p_engagement_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  insert into public.job_activities (engagement_id, template_id, phase, code, title, levels, planned_hours, sort_order)
  select e.id, t.id, t.phase, t.code, t.title,
         array_remove(array[case when t.review_lead then 'lead' end, case when t.review_manager then 'manager' end,
                            case when t.review_eqcr then 'eqcr' end, case when t.review_partner then 'partner' end], null),
         t.default_hours, t.sort_order
  from public.engagements e join public.activity_templates t on t.unit_id = e.unit_id and t.is_active
  where e.id = p_engagement_id
  on conflict (engagement_id, code) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
create or replace function public.pull_job_templates(p_engagement_id uuid)
returns int language plpgsql security definer set search_path = public as $$
begin
  if not public.can_plan_jobs(p_engagement_id) then raise exception 'Not permitted' using errcode = '42501'; end if;
  return public.copy_job_templates(p_engagement_id);
end $$;
create or replace function public.tg_engagement_jobs_create()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.copy_job_templates(new.id);
  return null;
end $$;
create trigger engagements_jobs_create after insert on public.engagements for each row execute function public.tg_engagement_jobs_create();
select public.copy_job_templates(id) from public.engagements where status not in ('completed', 'archived') and deleted_at is null;

/* Allocate: scope in, owner, hours, days. */
create or replace function public.save_job_activity(p_id uuid, p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare a record; e record; v_owner uuid; v_start date; v_end date; v_active boolean;
begin
  select * into a from public.job_activities where id = p_id for update;
  if a.id is null or not public.can_plan_jobs(a.engagement_id) then
    raise exception 'Only the team lead, manager, partner or an admin can allocate work' using errcode = '42501';
  end if;
  if a.status in ('in_review', 'complete') then raise exception '% is already %', a.code, case a.status when 'in_review' then 'in review' else 'complete' end; end if;
  select x.planned_start, pl.planned_end into e from public.engagements x join public.engagement_plans pl on pl.engagement_id = x.id where x.id = a.engagement_id;
  v_active := coalesce((p ->> 'is_active')::boolean, a.is_active);
  v_owner := case when p ? 'owner_id' then nullif(p ->> 'owner_id', '')::uuid else a.owner_id end;
  v_start := case when p ? 'starts_on' then nullif(p ->> 'starts_on', '')::date else a.starts_on end;
  v_end := case when p ? 'ends_on' then nullif(p ->> 'ends_on', '')::date else a.ends_on end;
  if v_start is not null and v_end is null then v_end := v_start; end if;
  if v_end is not null and v_start is null then v_start := v_end; end if;
  if v_end < v_start then raise exception 'The last day cannot be before the first day'; end if;
  if v_owner is not null and not exists (select 1 from public.engagement_team where engagement_id = a.engagement_id and user_id = v_owner) then
    raise exception 'The owner must be on the engagement team';
  end if;
  if v_start < e.planned_start or v_end > e.planned_end then
    raise exception 'Choose days inside the engagement: % to %', coalesce(to_char(e.planned_start, 'DD Mon YYYY'), 'open'), coalesce(to_char(e.planned_end, 'DD Mon YYYY'), 'open');
  end if;
  update public.job_activities set is_active = v_active, owner_id = v_owner, starts_on = v_start, ends_on = v_end,
    planned_hours = case when p ? 'planned_hours' then nullif(p ->> 'planned_hours', '')::numeric else planned_hours end,
    title = case when p ? 'title' then trim(p ->> 'title') else title end,
    /* a new end date gives the clock a fresh start */
    auto_opened_at = case when v_end is distinct from a.ends_on then null else auto_opened_at end
  where id = p_id;
  if v_active and v_owner is not null and (v_owner is distinct from a.owner_id or not a.is_active) then
    perform public.notify_link(v_owner, 'job_assigned', 'Work assigned to you: ' || a.code || ' ' || a.title,
      coalesce('From ' || to_char(v_start, 'DD Mon') || ' to ' || to_char(v_end, 'DD Mon YYYY') || '. ', '')
        || (select c.name || ', ' || x.code from public.engagements x join public.clients c on c.id = x.client_id where x.id = a.engagement_id),
      '/dashboard/jobs/' || a.engagement_id || '?activity=' || a.id, a.engagement_id);
  end if;
end $$;

create or replace function public.add_job_activity(p_engagement_id uuid, p_phase public.job_phase, p_title text, p_levels text[])
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_prefix text; v_no int;
begin
  if not public.can_plan_jobs(p_engagement_id) then raise exception 'Not permitted' using errcode = '42501'; end if;
  perform 1 from public.engagements where id = p_engagement_id for update;
  v_prefix := case p_phase when 'planning' then 'PLN' when 'execution' then 'EXE' else 'FIN' end;
  select coalesce(max(substring(code from '[0-9]+$')::int), 0) + 1 into v_no from public.job_activities
  where engagement_id = p_engagement_id and code ~ ('^' || v_prefix || '-[0-9]+$');
  insert into public.job_activities (engagement_id, phase, code, title, levels, is_active, sort_order)
  values (p_engagement_id, p_phase, v_prefix || '-' || lpad(v_no::text, 2, '0'), trim(p_title),
          array(select l from unnest(array['lead', 'manager', 'eqcr', 'partner']) l where l = any(p_levels)), true,
          case p_phase when 'planning' then 900 when 'execution' then 1900 else 2900 end + v_no)
  returning id into v_id;
  return v_id;
end $$;

/* ---------------------------------------------------------------------------
   3. The review chain
   --------------------------------------------------------------------------- */
/* p_from plus N hours, not counting Saturdays and Sundays (Lagos). */
create or replace function public.add_weekday_hours(p_from timestamptz, p_hours int)
returns timestamptz language plpgsql stable as $$
declare v timestamptz := p_from; n int := greatest(p_hours, 0);
begin
  while n > 0 loop
    v := v + interval '1 hour';
    if extract(isodow from v at time zone 'Africa/Lagos') < 6 then n := n - 1; end if;
  end loop;
  return v;
end $$;

/* Tell the current reviewer, once, when their turn has begun. */
create or replace function public.notify_current_review(p_activity uuid, p_now timestamptz default now())
returns boolean language plpgsql security definer set search_path = public as $$
declare a record; r record; v_owner text;
begin
  select * into r from public.job_reviews where activity_id = p_activity and status = 'current' and notified_at is null and opened_at <= p_now;
  if r.activity_id is null then return false; end if;
  select x.*, e.code as eng_code, c.name as client_name into a from public.job_activities x
  join public.engagements e on e.id = x.engagement_id join public.clients c on c.id = e.client_id where x.id = p_activity;
  v_owner := coalesce(public.actor_name(a.owner_id), 'The team');
  update public.job_reviews set notified_at = p_now where activity_id = p_activity and level = r.level;
  perform public.notify_link(public.job_level_holder(a.engagement_id, r.level), 'job_review_due',
    'Review due to you: ' || a.code || ' ' || a.title,
    v_owner || ' finished this on ' || a.client_name || ' (' || a.eng_code || '). Your ' || public.job_level_label(r.level) || ' review is due by '
      || to_char(r.due_at at time zone 'Africa/Lagos', 'DD Mon, HH24:MI') || '.',
    '/dashboard/jobs/' || a.engagement_id || '?activity=' || a.id, a.engagement_id);
  return true;
end $$;

/* Move to the next level that has a reviewer; complete when none is left. */
create or replace function public.advance_job_review(p_activity uuid, p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare a record; r record; v_open timestamptz; v_holder uuid; v_first boolean;
begin
  select * into a from public.job_activities where id = p_activity for update;
  v_first := not exists (select 1 from public.job_reviews where activity_id = p_activity and status = 'approved');
  for r in select * from public.job_reviews where activity_id = p_activity and status in ('waiting', 'returned') order by position loop
    v_holder := public.job_level_holder(a.engagement_id, r.level);
    if v_holder is null or v_holder = a.owner_id then
      update public.job_reviews set status = 'skipped', decided_at = p_now,
        note = case when v_holder is null then 'No ' || public.job_level_label(r.level) || ' on this engagement' else 'The owner cannot review their own work' end
      where activity_id = p_activity and level = r.level;
      continue;
    end if;
    v_open := case when v_first then p_now else public.add_weekday_hours(p_now, public.job_setting('review_gap_hours')::int) end;
    update public.job_reviews set status = 'current', opened_at = v_open, notified_at = null, nudged_at = null, decided_at = null, reviewer_id = null,
      due_at = public.add_weekday_hours(v_open, public.job_setting('review_window_hours')::int)
    where activity_id = p_activity and level = r.level;
    update public.job_activities set status = 'in_review' where id = p_activity;
    perform public.notify_current_review(p_activity, p_now);
    return;
  end loop;
  update public.job_activities set status = 'complete', completed_at = p_now where id = p_activity;
  perform public.notify_link(a.owner_id, 'job_complete', 'Signed off: ' || a.code || ' ' || a.title, 'Every review on this activity is done.',
    '/dashboard/jobs/' || a.engagement_id || '?activity=' || a.id, a.engagement_id);
end $$;

/* Send finished work to review. Review starts one level above whoever did it;
   returned work goes back to the level that returned it. */
create or replace function public.open_job_review(p_activity uuid, p_now timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare a record; v_rank int;
begin
  select * into a from public.job_activities where id = p_activity for update;
  if a.status <> 'returned' then
    v_rank := coalesce((select case team_role::text when 'partner' then 4 when 'manager' then 3 when 'lead' then 2 else 1 end
                        from public.engagement_team where engagement_id = a.engagement_id and user_id = a.owner_id), 1);
    delete from public.job_reviews where activity_id = p_activity;
    insert into public.job_reviews (activity_id, engagement_id, level, position)
    select a.id, a.engagement_id, x.level, x.pos from (values ('lead', 1, 2), ('manager', 2, 3), ('eqcr', 3, 9), ('partner', 4, 4)) x(level, pos, rank)
    where x.level = any(a.levels) and x.rank > v_rank;
    if exists (select 1 from public.job_reviews where activity_id = p_activity)
       and not exists (select 1 from public.job_reviews r where r.activity_id = p_activity
                       and public.job_level_holder(a.engagement_id, r.level) is not null and public.job_level_holder(a.engagement_id, r.level) <> a.owner_id) then
      raise exception 'Nobody on this engagement can review %. Add a reviewer to the team first.', a.code;
    end if;
  end if;
  update public.job_activities set submitted_at = p_now where id = p_activity;
  perform public.advance_job_review(p_activity, p_now);
end $$;

/* The owner's side: start, log hours, tick complete. */
create or replace function public.work_job_activity(p_id uuid, p_action text, p_hours numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare a record;
begin
  select * into a from public.job_activities where id = p_id for update;
  if a.id is null or not public.can_view_jobs(a.engagement_id) or not (a.owner_id = auth.uid() or public.can_plan_jobs(a.engagement_id)) then
    raise exception 'Only the owner or the engagement leads can update this activity' using errcode = '42501';
  end if;
  if not a.is_active then raise exception 'This activity is not in scope'; end if;
  if a.owner_id is null then raise exception 'Assign an owner first'; end if;
  if p_hours is not null and p_hours < 0 then raise exception 'Hours cannot be negative'; end if;
  if p_action = 'start' then
    if a.status <> 'not_started' then raise exception 'This activity has already started'; end if;
    update public.job_activities set status = 'in_progress' where id = p_id;
  elsif p_action = 'log' then
    update public.job_activities set actual_hours = p_hours, status = case when status = 'not_started' then 'in_progress' else status end where id = p_id;
  elsif p_action = 'complete' then
    if a.status in ('in_review', 'complete') then raise exception 'This activity is already in review or complete'; end if;
    if public.job_setting('require_actual_hours')::boolean and coalesce(p_hours, a.actual_hours) is null then raise exception 'Log the actual hours first'; end if;
    update public.job_activities set actual_hours = coalesce(p_hours, actual_hours) where id = p_id;
    perform public.open_job_review(p_id);
  else raise exception 'Unknown action'; end if;
end $$;

create or replace function public.review_job_activity(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a record; r record;
begin
  select * into a from public.job_activities where id = p_id for update;
  select * into r from public.job_reviews where activity_id = p_id and status = 'current';
  if r.activity_id is null then raise exception 'This activity is not waiting for a review'; end if;
  if public.job_level_holder(a.engagement_id, r.level) is distinct from auth.uid() then
    raise exception 'This review belongs to the %', public.job_level_label(r.level) using errcode = '42501';
  end if;
  if a.owner_id = auth.uid() then raise exception 'You cannot review your own work' using errcode = '42501'; end if;
  if not p_approve and nullif(trim(p_note), '') is null then raise exception 'Say what needs to change'; end if;
  update public.job_reviews set status = case when p_approve then 'approved' else 'returned' end, reviewer_id = auth.uid(), decided_at = now(),
    note = nullif(trim(p_note), '') where activity_id = p_id and level = r.level;
  if p_approve then
    perform public.advance_job_review(p_id);
  else
    update public.job_activities set status = 'returned' where id = p_id;
    perform public.notify_link(a.owner_id, 'job_returned', 'Returned to you: ' || a.code || ' ' || a.title,
      public.actor_name(auth.uid()) || ': ' || trim(p_note), '/dashboard/jobs/' || a.engagement_id || '?activity=' || a.id, a.engagement_id);
  end if;
end $$;

/* ---------------------------------------------------------------------------
   4. The clock. Service role only; safe to run as often as you like.
   --------------------------------------------------------------------------- */
create table public.timeline_log (
  engagement_id  uuid not null references public.engagements (id) on delete cascade,
  kind           text not null,
  local_date     date not null,
  primary key (engagement_id, kind, local_date)
);

create or replace function public.run_job_timeline(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_local timestamp := p_now at time zone 'Africa/Lagos'; v_day date := v_local::date; v_time time := v_local::time;
  v_opened int := 0; v_told int := 0; v_late int := 0; v_docs int := 0; r record; v_next record; u uuid;
begin
  /* Only on weekdays and in working hours, with the last hour included so an
     hourly job still catches a notify time close to the end of the day. */
  if extract(isodow from v_local) > 5 or v_time < public.job_setting('work_start')::time
     or v_time >= least(public.job_setting('work_end')::time, '22:59'::time) + interval '1 hour' then
    return jsonb_build_object('skipped', 'outside working hours');
  end if;

  if public.job_setting('auto_advance')::boolean then
    for r in
      select a.id, a.code, a.engagement_id, a.owner_id, a.title from public.job_activities a join public.engagements e on e.id = a.engagement_id
      left join public.engagement_plans p on p.engagement_id = e.id
      where a.is_active and a.owner_id is not null and a.status in ('not_started', 'in_progress') and a.auto_opened_at is null
        and (a.ends_on < v_day or (a.ends_on = v_day and v_time >= public.job_setting('notify_time')::time))
        and e.deleted_at is null and e.locked_at is null and e.status not in ('completed', 'archived') and not coalesce(p.on_hold, false)
      order by a.ends_on limit 500
    loop
      update public.job_activities set auto_opened_at = p_now where id = r.id;
      begin
        perform public.open_job_review(r.id, p_now);
        v_opened := v_opened + 1;
        perform public.notify_link(r.owner_id, 'job_due', 'Moved to review: ' || r.code || ' ' || r.title,
          'The planned days have ended. If the work is not finished, tell your reviewer.', '/dashboard/jobs/' || r.engagement_id || '?activity=' || r.id, r.engagement_id);
      exception when others then
        perform public.notify_link((select lead_id from public.engagements where id = r.engagement_id), 'job_due', 'Needs a reviewer: ' || r.code || ' ' || r.title,
          sqlerrm, '/dashboard/jobs/' || r.engagement_id || '?activity=' || r.id, r.engagement_id);
      end;
    end loop;
  end if;

  for r in select v.activity_id from public.job_reviews v join public.engagements e on e.id = v.engagement_id
           where v.status = 'current' and v.notified_at is null and v.opened_at <= p_now and e.deleted_at is null and e.locked_at is null loop
    if public.notify_current_review(r.activity_id, p_now) then v_told := v_told + 1; end if;
  end loop;

  /* Window passed: remind the reviewer and give the next level a heads-up. */
  for r in select v.*, a.code, a.title from public.job_reviews v join public.job_activities a on a.id = v.activity_id
           join public.engagements e on e.id = v.engagement_id
           where v.status = 'current' and v.due_at < p_now and v.nudged_at is null and e.deleted_at is null and e.locked_at is null loop
    update public.job_reviews set nudged_at = p_now where activity_id = r.activity_id and level = r.level;
    perform public.notify_link(public.job_level_holder(r.engagement_id, r.level), 'job_review_late', 'Review overdue: ' || r.code || ' ' || r.title,
      'The review window has passed. The next level is waiting on you.', '/dashboard/jobs/' || r.engagement_id || '?activity=' || r.activity_id, r.engagement_id);
    select * into v_next from public.job_reviews where activity_id = r.activity_id and status = 'waiting' and position > r.position order by position limit 1;
    if v_next.activity_id is not null then
      perform public.notify_link(public.job_level_holder(r.engagement_id, v_next.level), 'job_review_next', 'Running late, you are next: ' || r.code || ' ' || r.title,
        'The ' || public.job_level_label(r.level) || ' review has passed its window.', '/dashboard/jobs/' || r.engagement_id || '?activity=' || r.activity_id, r.engagement_id);
    end if;
    v_late := v_late + 1;
  end loop;

  /* Bridge documents: two days before the due date, and the first working day
     after it. Friday looks past the weekend, Monday looks back over it. */
  for r in
    select i.engagement_id, x.kind, count(*)::int as n from public.request_items i join public.engagements e on e.id = i.engagement_id
    join (values
      ('documents_due_soon', v_day + 2, v_day + case when extract(isodow from v_day) = 5 then 4 else 2 end),
      ('documents_overdue', v_day - case when extract(isodow from v_day) = 1 then 3 else 1 end, v_day - 1)) x(kind, d1, d2) on i.due_date between x.d1 and x.d2
    where i.status in ('requested', 'queried') and not i.is_waived and not i.is_locked and e.status in ('pre_engagement', 'in_progress') and e.deleted_at is null
      and not exists (select 1 from public.timeline_log l where l.engagement_id = i.engagement_id and l.kind = x.kind and l.local_date = v_day)
    group by 1, 2
  loop
    insert into public.timeline_log values (r.engagement_id, r.kind, v_day);
    for u in select * from public.role_recipients(r.engagement_id, 'submissions') loop
      perform public.notify(u, r.kind, r.n || case when r.n = 1 then ' request' else ' requests' end
        || case when r.kind = 'documents_overdue' then ' now overdue from the client' else ' due from the client soon' end,
        (select c.name || ', ' || e.code from public.engagements e join public.clients c on c.id = e.client_id where e.id = r.engagement_id), r.engagement_id);
    end loop;
    v_docs := v_docs + 1;
  end loop;
  return jsonb_build_object('opened', v_opened, 'notified', v_told, 'late', v_late, 'documents', v_docs);
end $$;

/* ---------------------------------------------------------------------------
   5. Who is told, by role. "Review due to me" is not in the matrix: it always
      reaches the reviewer, in the app and by e-mail.
   --------------------------------------------------------------------------- */
alter table public.engagement_notification_settings add column role_matrix jsonb;
grant update (role_matrix) on public.engagement_notification_settings to authenticated;

create or replace function public.role_notified(p_engagement_id uuid, p_event text, p_role text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    ((select role_matrix from public.engagement_notification_settings where engagement_id = p_engagement_id) -> p_event ->> p_role)::boolean,
    (public.setting('notification_matrix') -> p_event ->> p_role)::boolean,
    p_event = 'events' or p_role in ('member', 'lead'))
$$;
create or replace function public.role_recipients(p_engagement_id uuid, p_event text)
returns setof uuid language sql stable security definer set search_path = public as $$
  select user_id from public.engagement_team where engagement_id = p_engagement_id and public.role_notified(p_engagement_id, p_event, team_role::text)
  union
  select eqcr_id from public.engagement_plans where engagement_id = p_engagement_id and eqcr_id is not null and public.role_notified(p_engagement_id, p_event, 'eqcr')
$$;

/* Client activity on a request: the people it is assigned to, plus the roles
   switched on; the team lead when that leaves nobody. */
create or replace function public.item_firm_recipients(p_item uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  with i as (select id, engagement_id from public.request_items where id = p_item),
  r as (
    select a.user_id from public.request_item_assignees a where a.request_item_id = p_item and a.side = 'firm'
    union select x from i cross join lateral public.role_recipients(i.engagement_id, 'submissions') x
    union select x from i cross join lateral public.role_recipients(i.engagement_id, 'comments') x)
  select user_id from r
  union
  select e.lead_id from i join public.engagements e on e.id = i.engagement_id where not exists (select 1 from r)
$$;

create or replace function public.notify(
  p_user uuid, p_type text, p_title text, p_body text,
  p_engagement_id uuid, p_item_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_is_client boolean; v_link text; v_event text; v_role text;
begin
  if p_user is null or p_user = auth.uid() then return; end if;
  if p_item_id is not null and not public.can_user_view_request_item(p_user, p_item_id) then return; end if;
  select app_role = 'client' into v_is_client from public.profiles where id = p_user and is_active;
  if v_is_client is null then return; end if;
  v_event := case when p_type in ('item_submitted', 'sample_provided') then 'submissions' when p_type in ('comment', 'comment_added', 'new_comment') then 'comments' end;
  if not v_is_client and v_event is not null and p_item_id is not null
     and not exists (select 1 from public.request_item_assignees a where a.request_item_id = p_item_id and a.user_id = p_user) then
    v_role := coalesce((select team_role::text from public.engagement_team where engagement_id = p_engagement_id and user_id = p_user), 'eqcr');
    if not public.role_notified(p_engagement_id, v_event, v_role)
       and not (v_role = 'lead' and not exists (select 1 from public.role_recipients(p_engagement_id, v_event))) then return; end if;
  end if;
  v_link := case when v_is_client then '/portal/' else '/engagements/' end || p_engagement_id::text
            || case when p_item_id is not null then '?item=' || p_item_id::text else '' end;
  insert into public.notifications (user_id, type, title, body, link, engagement_id, request_item_id)
  values (p_user, p_type, p_title, left(p_body, 500), v_link, p_engagement_id, p_item_id);
end $$;

create or replace function public.tg_event_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if auth.uid() is null then return null; end if;
  for u in select * from public.role_recipients(new.engagement_id, 'events') loop
    perform public.notify(u, 'event_added', 'New ' || replace(new.kind::text, '_', ' ') || ': ' || new.title,
      to_char(new.starts_on, 'Dy DD Mon YYYY') || coalesce(' to ' || to_char(new.ends_on, 'Dy DD Mon YYYY'), ''), new.engagement_id);
  end loop;
  return null;
end $$;
create trigger engagement_events_notify after insert on public.engagement_events for each row execute function public.tg_event_notify();

/* Reviews due are e-mailed even when instant e-mails are off for the team. */
do $$
declare v_src text;
begin
  v_src := pg_get_functiondef('public.email_dispatch_queue(int, interval)'::regprocedure);
  if position('and not coalesce(s.team_instant, true)' in v_src) = 0 then raise exception 'email_dispatch_queue has changed; update migration 0016'; end if;
  execute replace(v_src, 'and not coalesce(s.team_instant, true)',
                         'and not coalesce(s.team_instant, true) and n.type not in (''job_review_due'', ''job_review_late'')');
end $$;

/* ---------------------------------------------------------------------------
   6. Personal calendar feed: activities you own and reviews due to you
   --------------------------------------------------------------------------- */
alter function public.calendar_feed(text) rename to calendar_feed_bridge;
revoke execute on function public.calendar_feed_bridge(text) from public, anon, authenticated;
create or replace function public.calendar_feed(p_token text)
returns table (uid text, summary text, description text, starts_on date, ends_on date, kind text)
language sql stable security definer set search_path = public as $$
  with me as (select id from public.profiles where calendar_feed_token = p_token and length(p_token) >= 8 and is_active and app_role <> 'client')
  select b.* from public.calendar_feed_bridge(p_token) b
  where not exists (select 1 from public.engagements e where e.deleted_at is not null and b.summary like '[' || e.code || ']%')
  union all
  select 'job-' || a.id || '@kp-bridge', '[' || e.code || '] ' || a.code || ' ' || a.title, e.name, a.starts_on,
         case when a.ends_on > a.starts_on then a.ends_on end, 'milestone'
  from public.job_activities a join me on me.id = a.owner_id join public.engagements e on e.id = a.engagement_id and e.deleted_at is null
  where a.is_active and a.starts_on is not null and a.status <> 'complete'
  union all
  select 'review-' || r.activity_id || '-' || r.level || '@kp-bridge', '[' || e.code || '] Review due: ' || a.code || ' ' || a.title, e.name,
         (r.due_at at time zone 'Africa/Lagos')::date, null::date, 'deadline'
  from public.job_reviews r join public.job_activities a on a.id = r.activity_id join public.engagements e on e.id = r.engagement_id and e.deleted_at is null
  join me on me.id = public.job_level_holder(r.engagement_id, r.level)
  where r.status = 'current'
  order by 4
$$;
grant execute on function public.calendar_feed(text) to authenticated, anon, service_role;

/* ---------------------------------------------------------------------------
   Security, audit, realtime
   --------------------------------------------------------------------------- */
do $$
declare t text;
begin
  foreach t in array array['activity_templates', 'job_activities', 'job_reviews', 'timeline_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant select on public.activity_templates, public.job_activities, public.job_reviews to authenticated;
grant insert, update on public.activity_templates to authenticated;
create policy templates_select on public.activity_templates for select to authenticated using (public.in_unit(unit_id));
create policy templates_ins on public.activity_templates for insert to authenticated with check (public.can_manage_planning(unit_id));
create policy templates_upd on public.activity_templates for update to authenticated using (public.can_manage_planning(unit_id)) with check (public.can_manage_planning(unit_id));
create policy jobs_select on public.job_activities for select to authenticated using (public.can_view_jobs(engagement_id));
create policy reviews_select on public.job_reviews for select to authenticated using (public.can_view_jobs(engagement_id));

create trigger job_activities_locked before insert or update or delete on public.job_activities for each row execute function public.tg_engagement_locked();
create trigger audit_activity_templates after insert or update or delete on public.activity_templates for each row execute function public.tg_audit_row('activity_template');
create trigger audit_job_activities after update or delete on public.job_activities for each row execute function public.tg_audit_row('job_activity');

/* Reviews have a two-part key, so they are audited by hand. */
create or replace function public.tg_audit_job_review()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (actor_id, actor_role, action, entity_type, entity_id, engagement_id, before, after)
  values (auth.uid(), public.current_app_role()::text, 'job_review.status_changed', 'job_review', new.activity_id || ':' || new.level, new.engagement_id, to_jsonb(old), to_jsonb(new));
  return null;
end $$;
create trigger audit_job_reviews after update of status on public.job_reviews for each row execute function public.tg_audit_job_review();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.job_activities;
  end if;
end $$;

revoke execute on function
  public.job_setting(text), public.job_level_holder(uuid, text), public.job_level_label(text), public.can_view_jobs(uuid), public.can_plan_jobs(uuid),
  public.copy_job_templates(uuid), public.pull_job_templates(uuid), public.tg_engagement_jobs_create(), public.save_job_activity(uuid, jsonb),
  public.add_job_activity(uuid, public.job_phase, text, text[]), public.add_weekday_hours(timestamptz, int), public.notify_current_review(uuid, timestamptz),
  public.advance_job_review(uuid, timestamptz), public.open_job_review(uuid, timestamptz), public.work_job_activity(uuid, text, numeric),
  public.review_job_activity(uuid, boolean, text), public.run_job_timeline(timestamptz), public.role_notified(uuid, text, text),
  public.role_recipients(uuid, text), public.tg_event_notify(), public.tg_audit_job_review()
from public, anon, authenticated;
grant execute on function
  public.can_view_jobs(uuid), public.can_plan_jobs(uuid), public.pull_job_templates(uuid), public.save_job_activity(uuid, jsonb),
  public.add_job_activity(uuid, public.job_phase, text, text[]), public.work_job_activity(uuid, text, numeric), public.review_job_activity(uuid, boolean, text)
to authenticated;
grant execute on function public.run_job_timeline(timestamptz) to service_role;
