/* =============================================================================
   0018  Stages, comments and faster pages

     1. Stage names: Pre-engagement (list being prepared or approved),
        Pre-execution (sent to the client), Execution, Completed, Archived.
        Suspended is a flag on the engagement, as before.
     2. Execution starts by itself once every critical item is accepted or
        waived and the start date has arrived.
     3. Clients are reminded of missing critical items ten days before the start
     4. Comments on an engagement: firm only, with who and when
     5. session_context(): one call for what every page needs to know first
   ============================================================================= */
set client_min_messages = warning;

/* ---------------------------------------------------------------------------
   1. Names
   --------------------------------------------------------------------------- */
create or replace function public.default_stage_labels()
returns jsonb language sql immutable as $$
  select '{"draft": "Pre-engagement", "awaiting_approval": "Pre-engagement", "pre_engagement": "Pre-execution",
           "in_progress": "Execution", "completed": "Completed", "archived": "Archived"}'::jsonb
$$;
/* Names the firm chose itself are kept. */
update public.app_settings set value = value
  || case when value ->> 'draft' = 'Draft' then '{"draft": "Pre-engagement"}'::jsonb else '{}'::jsonb end
  || case when value ->> 'awaiting_approval' = 'Approval' then '{"awaiting_approval": "Pre-engagement"}'::jsonb else '{}'::jsonb end
where key = 'stage_labels';

/* ---------------------------------------------------------------------------
   2. Automatic start
   --------------------------------------------------------------------------- */
/* Off after someone moves the engagement back by hand, so it stays back. */
alter table public.engagements add column auto_start boolean not null default true;

do $$
declare v_src text; v_find text := 'status = p_to,';
begin
  v_src := pg_get_functiondef('public.transition_engagement(uuid, public.engagement_status, text)'::regprocedure);
  if position(v_find in v_src) = 0 then raise exception 'transition_engagement has changed; update migration 0018'; end if;
  /* Pressing the button just after the automatic move is not an error. */
  if position('if p_to = ''in_progress'' and v_from in' in v_src) = 0 then raise exception 'transition_engagement has changed; update migration 0018'; end if;
  v_src := replace(v_src, 'if p_to = ''in_progress'' and v_from in', 'if p_to = v_from then return; end if;
  if p_to = ''in_progress'' and v_from in');
  execute replace(v_src, v_find, v_find || ' auto_start = case when p_to = ''pre_engagement'' and v_from = ''in_progress'' then false when p_to = ''in_progress'' then true else auto_start end,');
end $$;

create or replace function public.start_execution_if_ready(p_engagement_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  e record; g record;
  v_prev text := coalesce(current_setting('app.workflow', true), ''); v_note text := coalesce(current_setting('app.status_note', true), '');
begin
  select x.id, x.planned_start into e from public.engagements x left join public.engagement_plans p on p.engagement_id = x.id
  where x.id = p_engagement_id and x.status in ('pre_engagement', 'acceptance_review', 'accepted') and x.auto_start
    and x.deleted_at is null and x.locked_at is null and not coalesce(p.on_hold, false);
  if not found or e.planned_start > public.lagos_today() then return false; end if;
  select * into g from public.critical_gate_all(p_engagement_id);
  /* Without a start date, the critical items decide on their own. */
  if g.critical_satisfied < g.critical_total or (e.planned_start is null and g.critical_total = 0) then return false; end if;
  perform set_config('app.workflow', 'on', true);
  perform set_config('app.status_note', 'Moved automatically: ' || case when g.critical_total = 0 then 'the start date arrived'
    when e.planned_start is null then 'every critical item is in' else 'every critical item is in and the start date has arrived' end, true);
  update public.engagements set status = 'in_progress', fieldwork_started_at = coalesce(fieldwork_started_at, now()) where id = p_engagement_id;
  perform set_config('app.workflow', v_prev, true);
  perform set_config('app.status_note', v_note, true);
  return true;
end $$;

create or replace function public.tg_start_execution()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.start_execution_if_ready(case tg_table_name when 'engagements' then (to_jsonb(new) ->> 'id')::uuid
    else (to_jsonb(case when tg_op = 'DELETE' then old else new end) ->> 'engagement_id')::uuid end);
  return null;
end $$;
create trigger request_items_start_execution after update of status, is_waived, is_critical on public.request_items
  for each row execute function public.tg_start_execution();
create trigger request_items_start_execution_del after delete on public.request_items
  for each row when (old.is_critical) execute function public.tg_start_execution();
create trigger engagements_start_execution after update of planned_start on public.engagements
  for each row when (new.planned_start is distinct from old.planned_start) execute function public.tg_start_execution();

/* ---------------------------------------------------------------------------
   3. The clock: start what is due, and remind clients before the start
   --------------------------------------------------------------------------- */
insert into public.app_settings (key, value) values ('execution_reminder_days', '10'::jsonb) on conflict (key) do nothing;

create or replace function public.run_engagement_stages(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_local timestamp := p_now at time zone 'Africa/Lagos'; v_day date := v_local::date;
  v_days int := coalesce((public.setting('execution_reminder_days') #>> '{}')::int, 10);
  v_started int := 0; v_reminded int := 0; r record; u record; v_kind text;
begin
  for r in select id from public.engagements where status in ('pre_engagement', 'acceptance_review', 'accepted') and auto_start
             and deleted_at is null and (planned_start is null or planned_start <= v_day) loop
    if public.start_execution_if_ready(r.id) then v_started := v_started + 1; end if;
  end loop;

  /* Weekdays in office hours only, so a weekend reminder goes out on Monday. */
  if v_days > 0 and extract(isodow from v_local) <= 5 and v_local::time between '08:00' and '18:00' then
    for r in
      select e.id, e.code, e.planned_start, c.name as client from public.engagements e join public.clients c on c.id = e.client_id
      left join public.engagement_plans p on p.engagement_id = e.id
      where e.status in ('pre_engagement', 'acceptance_review', 'accepted') and e.deleted_at is null and not coalesce(p.on_hold, false)
        and e.planned_start > v_day and e.planned_start <= v_day + v_days
        and exists (select 1 from public.request_items i where i.engagement_id = e.id and i.is_critical and not i.is_waived and i.status in ('requested', 'queried'))
        and not exists (select 1 from public.timeline_log l where l.engagement_id = e.id and l.kind = 'execution_reminder ' || e.planned_start)
    loop
      v_kind := 'execution_reminder ' || r.planned_start;
      insert into public.timeline_log values (r.id, v_kind, v_day);
      for u in
        select x.user_id, (select count(*) from public.request_items i where i.engagement_id = r.id and i.is_critical and not i.is_waived
                             and i.status in ('requested', 'queried') and public.can_user_view_request_item(x.user_id, i.id)) as n, x.firm
        from (select c.user_id, false as firm from public.engagement_client_access a join public.client_contacts c on c.id = a.contact_id
              where a.engagement_id = r.id and a.revoked_at is null and c.user_id is not null
              union select t.user_id, true from public.engagement_team t where t.engagement_id = r.id and t.team_role::text in ('partner', 'manager', 'lead')) x
      loop
        continue when u.n = 0;
        perform public.notify(u.user_id, 'execution_reminder',
          case when u.firm then r.client || ': work starts on ' || to_char(r.planned_start, 'FMDD FMMonth') else 'Our work starts on ' || to_char(r.planned_start, 'FMDD FMMonth YYYY') end,
          u.n || case when u.n = 1 then ' critical document is' else ' critical documents are' end || ' still needed before we can start'
            || case when u.firm then ' (' || r.code || '). The client has been reminded.' else '. Please upload in the portal.' end, r.id);
      end loop;
      v_reminded := v_reminded + 1;
    end loop;
  end if;
  return jsonb_build_object('started', v_started, 'reminded', v_reminded);
end $$;

/* ---------------------------------------------------------------------------
   4. Comments on an engagement. Clients never see them.
   --------------------------------------------------------------------------- */
create table public.engagement_comments (
  id             uuid primary key default gen_random_uuid(),
  engagement_id  uuid not null references public.engagements (id) on delete cascade,
  author_id      uuid references public.profiles (id) on delete set null default auth.uid(),
  body           text not null check (length(trim(body)) between 1 and 4000),
  created_at     timestamptz not null default now()
);
create index engagement_comments_idx on public.engagement_comments (engagement_id, created_at desc);
insert into public.engagement_comments (engagement_id, author_id, body, created_at)
select engagement_id, updated_by, left(trim(status_comment), 4000), updated_at from public.engagement_plans where length(trim(coalesce(status_comment, ''))) > 0;

/* The same people who see the plan: the team, the EQCR reviewer and planning leads. */
create or replace function public.can_see_engagement_plan(p_engagement_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.is_engagement_team(p_engagement_id)
    or exists (select 1 from public.engagement_plans where engagement_id = p_engagement_id and eqcr_id = auth.uid())
    or (public.is_engagement_member(p_engagement_id) and public.can_view_planning((select unit_id from public.engagements where id = p_engagement_id))), false)
$$;
alter table public.engagement_comments enable row level security;
create policy engagement_comments_select on public.engagement_comments for select to authenticated using (public.can_see_engagement_plan(engagement_id));
create policy engagement_comments_insert on public.engagement_comments for insert to authenticated
  with check (author_id = auth.uid() and public.can_see_engagement_plan(engagement_id));
create policy engagement_comments_delete on public.engagement_comments for delete to authenticated
  using (author_id = auth.uid() and public.can_see_engagement_plan(engagement_id));
grant select, insert, delete on public.engagement_comments to authenticated;
revoke all on public.engagement_comments from anon;
create trigger engagement_comments_locked before insert or update or delete on public.engagement_comments
  for each row execute function public.tg_engagement_locked();

/* ---------------------------------------------------------------------------
   5. One call instead of eight at the start of every page. It only ever
      describes the caller. The database still enforces every rule.
   --------------------------------------------------------------------------- */
create or replace function public.session_context()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_id uuid := auth.uid(); v_profile jsonb;
begin
  if v_id is null then return null; end if;
  select to_jsonb(p) into v_profile from public.profiles p where p.id = v_id;
  return jsonb_build_object(
    'profile', v_profile,
    'aal', coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', 'aal1'),
    'mfa_factors', (select count(*) from auth.mfa_factors f where f.user_id = v_id and f.status::text = 'verified'),
    'settings', (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from public.app_settings
                 where key in ('role_permissions', 'stage_labels', 'security.mfa_required_for_staff')),
    'units', case when v_profile ->> 'app_role' = 'client' then '[]'::jsonb
             else (select coalesce(jsonb_agg(to_jsonb(u) order by u.sort_order), '[]'::jsonb) from public.units u where u.is_active) end,
    'unit_ids', (select coalesce(jsonb_agg(unit_id), '[]'::jsonb) from public.profile_units where user_id = v_id));
end $$;

revoke execute on function public.start_execution_if_ready(uuid), public.tg_start_execution(), public.run_engagement_stages(timestamptz),
  public.can_see_engagement_plan(uuid), public.session_context() from public, anon, authenticated;
grant execute on function public.run_engagement_stages(timestamptz) to service_role;
grant execute on function public.can_see_engagement_plan(uuid), public.session_context() to authenticated;
