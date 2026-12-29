/* =============================================================================
   0015  Dashboard core

   The Dashboard is the system of record; Bridge consumes from it.

     1. Units, industries, staff levels, unit membership
     2. Planning permission and the engagement field permission matrix
     3. Engagement plan (STAFF ONLY table: clients can read their engagement
        row, so fees, comments and QC data never go on public.engagements)
     4. Engagement rules: name locked, no duplicates, admin-approved rename,
        transfer and delete, lock after completion
     5. Client allocation, proposals, reusable teams, leave placeholder
     6. create_dashboard_engagement(): the one create flow
     7. v_engagement_register: year / half-year classification with rollover
   ============================================================================= */
set client_min_messages = warning;

/* ---------------------------------------------------------------------------
   1. Units, industries, staff
   --------------------------------------------------------------------------- */
create table public.units (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z][A-Z0-9]{1,9}$'),
  name        text not null,
  is_active   boolean not null default false,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);
insert into public.units (code, name, is_active, sort_order) values
  ('AUD', 'Audit', true, 10), ('TAX', 'Tax', false, 20), ('ADV', 'Advisory', false, 30);

create table public.industries (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  is_active   boolean not null default true,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);
create unique index industries_name_uq on public.industries (lower(name));
insert into public.industries (name, sort_order)
select n, o * 10 from unnest(array[
  'Financial services', 'Fintech', 'Services', 'Agriculture', 'Oil and gas and exploration', 'Telecoms',
  'Health services', 'Law', 'Trading', 'Transportation', 'Energy', 'Consumer markets', 'Others'
]) with ordinality x(n, o);

create table public.profile_units (
  user_id   uuid not null references public.profiles (id) on delete cascade,
  unit_id   uuid not null references public.units (id) on delete cascade,
  added_by  uuid references public.profiles (id) on delete set null,
  added_at  timestamptz not null default now(),
  primary key (user_id, unit_id)
);
create index profile_units_unit_idx on public.profile_units (unit_id);

alter table public.profiles add column staff_level text
  check (staff_level in ('partner', 'manager', 'team_lead', 'team_member', 'associate_one'));

/* Everyone already in the firm belongs to Audit, the only unit switched on. */
insert into public.profile_units (user_id, unit_id)
select p.id, u.id from public.profiles p cross join public.units u
where p.app_role in ('super_admin', 'admin', 'staff') and u.code = 'AUD';

/* New firm users join automatically while only one unit is active. Once a
   second unit is on, an admin tags each new person. */
create or replace function public.tg_profile_default_unit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.app_role in ('super_admin', 'admin', 'staff')
     and (select count(*) from public.units where is_active) = 1
     and not exists (select 1 from public.profile_units where user_id = new.id) then
    insert into public.profile_units (user_id, unit_id) select new.id, id from public.units where is_active;
  end if;
  return null;
end $$;
create trigger profiles_default_unit after insert or update of app_role on public.profiles
  for each row execute function public.tg_profile_default_unit();

create or replace function public.user_in_unit(p_user uuid, p_unit uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.user_app_role(p_user) = 'super_admin', false)
      or (coalesce(public.user_app_role(p_user) in ('admin', 'staff'), false)
          and exists (select 1 from public.profile_units where user_id = p_user and unit_id = p_unit))
$$;
create or replace function public.in_unit(p_unit uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.user_in_unit(auth.uid(), p_unit)
$$;
create or replace function public.shares_unit_with(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_super_admin() or exists (
    select 1 from public.profile_units a join public.profile_units b on b.unit_id = a.unit_id
    where a.user_id = auth.uid() and b.user_id = p_user and public.is_staff())
$$;

/* ---------------------------------------------------------------------------
   2. Permissions
      manage_planning  allocation, proposals, teams, approvals, locking
   --------------------------------------------------------------------------- */
create or replace function public.default_role_permissions()
returns jsonb language sql immutable as $$
  select '{
    "admin": {"manage_users": false, "manage_clients": false, "manage_checklist": true,
              "view_all_engagements": true, "create_engagements": true, "manage_planning": true},
    "staff": {"manage_users": false, "manage_clients": false, "manage_checklist": false,
              "view_all_engagements": false, "create_engagements": true, "manage_planning": false}
  }'::jsonb
$$;

create or replace function public.user_can_manage_planning(p_user uuid, p_unit uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.user_has_app_permission(p_user, 'manage_planning') and public.user_in_unit(p_user, p_unit)
$$;
create or replace function public.can_manage_planning(p_unit uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.user_can_manage_planning(auth.uid(), p_unit)
$$;
/* Partners and managers read the planning data of their unit; admins with
   manage_planning also change it. */
create or replace function public.can_view_planning(p_unit uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_manage_planning(p_unit)
      or (public.in_unit(p_unit) and exists (
            select 1 from public.profiles where id = auth.uid() and staff_level in ('partner', 'manager')))
$$;

/* Who may change each part of an engagement: admin | partner | manager | lead
   | member, meaning that seniority on the engagement and above. Admins with
   manage_planning in the unit may change everything. */
create or replace function public.default_field_permissions()
returns jsonb language sql immutable as $$
  select '{"partner": "admin", "manager": "admin", "eqcr": "admin", "team": "lead", "dates_fees": "member",
           "status": "lead", "fee_status": "member", "file_status": "member", "qc_status": "lead",
           "lock": "admin"}'::jsonb
$$;
insert into public.app_settings (key, value) values ('engagement_field_permissions', public.default_field_permissions())
on conflict (key) do nothing;

/* ---------------------------------------------------------------------------
   3. Engagement columns and the staff-only plan
   --------------------------------------------------------------------------- */
alter table public.engagement_types add column unit_id uuid references public.units (id);
update public.engagement_types set unit_id = (select id from public.units where code = 'AUD');

alter table public.engagements
  add column unit_id     uuid references public.units (id),
  add column locked_at   timestamptz,
  add column locked_by   uuid references public.profiles (id) on delete set null,
  add column deleted_at  timestamptz,
  add column deleted_by  uuid references public.profiles (id) on delete set null;
update public.engagements e set unit_id = coalesce(
  (select t.unit_id from public.engagement_types t where t.id = e.engagement_type_id),
  (select id from public.units where code = 'AUD'));
alter table public.engagements alter column unit_id set not null;
create index engagements_unit_idx on public.engagements (unit_id, period_end desc);

create table public.engagement_plans (
  engagement_id   uuid primary key references public.engagements (id) on delete cascade,
  planned_end     date,
  fee             numeric(16,2) check (fee is null or fee >= 0),
  fee_status      text not null default 'not_invoiced' check (fee_status in ('not_invoiced', 'invoiced', 'part_paid', 'paid')),
  payment_date    date,
  file_status     text not null default 'not_started' check (file_status in ('not_started', 'draft', 'in_review', 'signed_off')),
  qc_status       text not null default 'not_required' check (qc_status in ('not_required', 'pending', 'in_review', 'cleared')),
  eqcr_id         uuid references public.profiles (id) on delete set null,
  on_hold         boolean not null default false,
  status_comment  text,
  updated_by      uuid references public.profiles (id) on delete set null,
  updated_at      timestamptz not null default now()
);
create index engagement_plans_eqcr_idx on public.engagement_plans (eqcr_id);
insert into public.engagement_plans (engagement_id) select id from public.engagements;

create or replace function public.tg_engagement_unit_default()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.unit_id is null then
    select unit_id into new.unit_id from public.engagement_types where id = new.engagement_type_id;
  end if;
  if new.unit_id is null then
    select id into new.unit_id from public.units where is_active order by sort_order limit 1;
  end if;
  if auth.uid() is not null and not public.in_unit(new.unit_id) then
    raise exception 'You do not belong to the unit this engagement type is for' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger engagements_unit_default before insert on public.engagements
  for each row execute function public.tg_engagement_unit_default();

create or replace function public.tg_engagement_plan_create()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.engagement_plans (engagement_id) values (new.id) on conflict do nothing;
  return null;
end $$;
create trigger engagements_plan_create after insert on public.engagements
  for each row execute function public.tg_engagement_plan_create();

create or replace function public.is_engagement_eqcr(p_engagement_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.engagement_plans where engagement_id = p_engagement_id and eqcr_id = auth.uid())
$$;

create or replace function public.can_edit_engagement_field(p_engagement_id uuid, p_field text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_unit uuid; v_min text; v_rank int; v_locked timestamptz;
begin
  select unit_id, locked_at into v_unit, v_locked from public.engagements where id = p_engagement_id and deleted_at is null;
  if v_unit is null or (v_locked is not null and p_field <> 'lock') then return false; end if;
  if public.can_manage_planning(v_unit) then return true; end if;
  v_min := coalesce(public.setting('engagement_field_permissions') ->> p_field,
                    public.default_field_permissions() ->> p_field, 'admin');
  v_rank := case public.team_role_on(p_engagement_id)::text
              when 'partner' then 4 when 'manager' then 3 when 'lead' then 2 when 'member' then 1 else 0 end;
  return v_rank >= case v_min when 'partner' then 4 when 'manager' then 3 when 'lead' then 2 when 'member' then 1 else 99 end;
end $$;

/* ---------------------------------------------------------------------------
   Visibility: unit is now the second gate, EQCR may read, deleted is hidden
   --------------------------------------------------------------------------- */
create or replace function public.user_can_view_engagement_firm(p_user uuid, p_engagement_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select e.deleted_at is null
       and public.user_in_unit(p_user, e.unit_id)
       and (public.user_app_role(p_user) = 'super_admin'
            or public.user_team_role(p_user, e.id) is not null
            or e.created_by = p_user
            or exists (select 1 from public.engagement_plans pl where pl.engagement_id = e.id and pl.eqcr_id = p_user)
            or public.user_has_app_permission(p_user, 'view_all_engagements'))
    from public.engagements e where e.id = p_engagement_id), false)
$$;

create or replace function public.user_is_engagement_client(p_user uuid, p_engagement_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.engagement_client_access a
    join public.client_contacts c on c.id = a.contact_id
    join public.engagements e on e.id = a.engagement_id
    join public.profiles p on p.id = c.user_id and p.is_active and p.app_role = 'client'
    where a.engagement_id = p_engagement_id and a.revoked_at is null and c.user_id = p_user
      and e.deleted_at is null and e.status not in ('draft', 'awaiting_approval'))
$$;
create or replace function public.user_has_engagement_client_access(p_user uuid, p_engagement_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.engagement_client_access a
    join public.client_contacts c on c.id = a.contact_id
    join public.engagements e on e.id = a.engagement_id and e.deleted_at is null
    join public.profiles p on p.id = c.user_id and p.is_active and p.app_role = 'client'
    where a.engagement_id = p_engagement_id and a.revoked_at is null and c.user_id = p_user)
$$;

/* Only people in the unit can be on its engagement teams, so team rights and
   unit rights can never disagree. */
create or replace function public.tg_engagement_team_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_unit uuid;
begin
  if not exists (select 1 from public.profiles where id = new.user_id and is_active and app_role in ('super_admin', 'admin', 'staff')) then
    raise exception 'Only active firm users can be on the engagement team';
  end if;
  select unit_id into v_unit from public.engagements where id = new.engagement_id;
  if not public.user_in_unit(new.user_id, v_unit) then
    raise exception '% does not belong to the unit of this engagement', public.actor_name(new.user_id);
  end if;
  if exists (select 1 from public.engagement_plans where engagement_id = new.engagement_id and eqcr_id = new.user_id) then
    raise exception 'The EQCR reviewer must be independent of the engagement team';
  end if;
  return new;
end $$;

/* ---------------------------------------------------------------------------
   4. Engagement rules
   --------------------------------------------------------------------------- */
create or replace function public.tg_engagement_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if tg_op = 'UPDATE' and new.name is distinct from old.name
     and coalesce(current_setting('app.engagement_change', true), '') <> 'on' then
    raise exception 'The engagement name is locked. Request a rename for an admin to approve.' using errcode = '42501';
  end if;
  if new.deleted_at is null and (tg_op = 'INSERT' or (new.client_id, new.engagement_type_id, new.period_end)
       is distinct from (old.client_id, old.engagement_type_id, old.period_end)) then
    perform pg_advisory_xact_lock(hashtext(new.client_id::text || new.engagement_type_id::text));
    select code into v_code from public.engagements
    where client_id = new.client_id and engagement_type_id = new.engagement_type_id
      and period_end = new.period_end and deleted_at is null and id <> new.id limit 1;
    if v_code is not null then
      raise exception 'This client already has an engagement of this type for the same period (%). Open that one instead.', v_code
        using errcode = '23505';
    end if;
  end if;
  return new;
end $$;
create trigger engagements_rules before insert or update on public.engagements
  for each row execute function public.tg_engagement_rules();

/* A locked engagement: nothing changes after sign-off. Jobs that run without a
   signed-in user (storage moves, e-mail bookkeeping) are not user edits. */
create or replace function public.tg_engagement_locked()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  if auth.uid() is not null and coalesce(current_setting('app.engagement_change', true), '') <> 'on' then
    v_id := case when tg_table_name = 'engagements' then (v_row ->> 'id')::uuid else (v_row ->> 'engagement_id')::uuid end;
    if exists (select 1 from public.engagements where id = v_id and locked_at is not null) then
      raise exception 'This engagement is locked. An admin must unlock it before anything can change.' using errcode = '42501';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
do $$
declare t text;
begin
  foreach t in array array['engagement_team', 'engagement_folders', 'request_items', 'request_item_files', 'comments',
                           'sample_schedules', 'sample_lines', 'engagement_documents', 'engagement_events',
                           'request_item_assignees', 'engagement_plans'] loop
    execute format('create trigger %I before insert or update or delete on public.%I for each row execute function public.tg_engagement_locked()',
                   t || '_locked', t);
  end loop;
end $$;
create trigger engagements_locked before update or delete on public.engagements
  for each row execute function public.tg_engagement_locked();

create or replace function public.set_engagement_lock(p_engagement_id uuid, p_locked boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select * into v from public.engagements where id = p_engagement_id for update;
  if v.id is null or not public.can_edit_engagement_field(p_engagement_id, 'lock') then
    raise exception 'Only an admin can lock or unlock an engagement' using errcode = '42501';
  end if;
  if p_locked and v.status not in ('completed', 'archived') then
    raise exception 'Complete the engagement before locking it';
  end if;
  perform set_config('app.engagement_change', 'on', true);
  update public.engagements set locked_at = case when p_locked then now() end,
                                locked_by = case when p_locked then auth.uid() end
  where id = p_engagement_id;
  perform set_config('app.engagement_change', '', true);
end $$;

/* Notification to a firm user with an explicit link (Dashboard pages). */
create or replace function public.notify_link(
  p_user uuid, p_type text, p_title text, p_body text, p_link text, p_engagement_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or p_user = auth.uid() then return; end if;
  if not exists (select 1 from public.profiles where id = p_user and is_active) then return; end if;
  insert into public.notifications (user_id, type, title, body, link, engagement_id)
  values (p_user, p_type, p_title, left(p_body, 500), p_link, p_engagement_id);
end $$;

create or replace function public.planning_admins(p_unit uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id from public.profiles p
  where p.is_active and p.app_role in ('super_admin', 'admin') and public.user_can_manage_planning(p.id, p_unit)
$$;

/* Role changes follow the field permission matrix. */
create or replace function public.apply_engagement_role(p_engagement_id uuid, p_user_id uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare v_eng record; v_old uuid; v_label text;
begin
  select * into v_eng from public.engagements where id = p_engagement_id for update;
  if v_eng.id is null then raise exception 'Engagement not found'; end if;
  if p_user_id is null then
    if p_role = 'lead' then raise exception 'An engagement must always have a team lead'; end if;
    if p_role = 'member' then raise exception 'Choose a person'; end if;
    update public.engagement_team set team_role = 'member'
    where engagement_id = p_engagement_id and team_role = p_role::public.team_role;
    return;
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id and is_active and app_role in ('super_admin', 'admin', 'staff')) then
    raise exception 'That person must be an active firm user';
  end if;
  if p_role in ('partner', 'manager', 'lead') then
    select user_id into v_old from public.engagement_team
    where engagement_id = p_engagement_id and team_role = p_role::public.team_role;
    if v_old = p_user_id then return; end if;
    if v_old is not null then
      update public.engagement_team set team_role = 'member' where engagement_id = p_engagement_id and user_id = v_old;
    end if;
  end if;
  insert into public.engagement_team (engagement_id, user_id, team_role, added_by)
  values (p_engagement_id, p_user_id, p_role::public.team_role, auth.uid())
  on conflict (engagement_id, user_id) do update set team_role = excluded.team_role;
  if p_role <> 'member' then
    v_label := case p_role when 'lead' then 'team lead' when 'partner' then 'engagement partner' else p_role end;
    perform public.notify(p_user_id, case when p_role = 'lead' then 'lead_assigned' else 'role_assigned' end,
      'You are now the ' || v_label || ': ' || v_eng.name,
      public.actor_name(auth.uid()) || ' made you the ' || v_label || ' on ' || v_eng.code || '.', p_engagement_id);
  end if;
end $$;

create or replace function public.set_engagement_role(p_engagement_id uuid, p_user_id uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare v_holds text;
begin
  if p_role is null or p_role not in ('partner', 'manager', 'lead', 'member') then
    raise exception 'Role must be partner, manager, lead or member';
  end if;
  if not public.can_edit_engagement_field(p_engagement_id, case when p_role in ('partner', 'manager') then p_role else 'team' end) then
    if p_role in ('partner', 'manager') and public.can_manage_engagement(p_engagement_id) then
      raise exception 'Changing the % needs admin approval. Send a transfer request.', p_role using errcode = '42501';
    end if;
    raise exception 'Only a partner, the team lead or a manager can change engagement roles' using errcode = '42501';
  end if;
  /* Moving the sitting partner or manager into another role vacates that seat,
     so it needs the same right as changing the seat itself. */
  select team_role::text into v_holds from public.engagement_team where engagement_id = p_engagement_id and user_id = p_user_id;
  if v_holds in ('partner', 'manager') and v_holds <> p_role and not public.can_edit_engagement_field(p_engagement_id, v_holds) then
    raise exception 'Changing the % needs admin approval. Send a transfer request.', v_holds using errcode = '42501';
  end if;
  perform public.apply_engagement_role(p_engagement_id, p_user_id, p_role);
end $$;

drop policy team_insert on public.engagement_team;
create policy team_insert on public.engagement_team for insert to authenticated with check (
  team_role::text <> 'lead' and public.can_edit_engagement_field(engagement_id,
    case when team_role::text in ('partner', 'manager') then team_role::text else 'team' end));
drop policy team_update on public.engagement_team;
create policy team_update on public.engagement_team for update to authenticated using (
  team_role::text <> 'lead' and public.can_edit_engagement_field(engagement_id,
    case when team_role::text in ('partner', 'manager') then team_role::text else 'team' end))
  with check (team_role::text <> 'lead' and public.can_edit_engagement_field(engagement_id,
    case when team_role::text in ('partner', 'manager') then team_role::text else 'team' end));
drop policy team_delete on public.engagement_team;
create policy team_delete on public.engagement_team for delete to authenticated using (
  team_role::text <> 'lead' and public.can_edit_engagement_field(engagement_id,
    case when team_role::text in ('partner', 'manager') then team_role::text else 'team' end));

/* Update the plan. Each key is checked against its own field permission. */
create or replace function public.update_engagement_plan(p_engagement_id uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare k text; v_field text; v_start date; v_end date; v_eqcr uuid; v_unit uuid;
begin
  if not public.is_engagement_member(p_engagement_id) then raise exception 'Not permitted' using errcode = '42501'; end if;
  for k in select jsonb_object_keys(p_patch) loop
    v_field := case
      when k in ('planned_start', 'planned_end', 'fee') then 'dates_fees'
      when k in ('fee_status', 'payment_date') then 'fee_status'
      when k = 'file_status' then 'file_status'
      when k = 'qc_status' then 'qc_status'
      when k in ('on_hold', 'status_comment') then 'status'
      when k = 'eqcr_id' then 'eqcr' end;
    if v_field is null then raise exception 'Unknown field %', k; end if;
    if not public.can_edit_engagement_field(p_engagement_id, v_field) then
      raise exception 'You cannot change % on this engagement', replace(k, '_', ' ') using errcode = '42501';
    end if;
  end loop;

  select unit_id, planned_start into v_unit, v_start from public.engagements where id = p_engagement_id for update;
  select planned_end into v_end from public.engagement_plans where engagement_id = p_engagement_id;
  if p_patch ? 'planned_start' then v_start := nullif(p_patch ->> 'planned_start', '')::date; end if;
  if p_patch ? 'planned_end' then v_end := nullif(p_patch ->> 'planned_end', '')::date; end if;
  if v_start is not null and v_end is not null and v_end < v_start then
    raise exception 'The end date cannot be before the start date';
  end if;
  if p_patch ? 'eqcr_id' then
    v_eqcr := nullif(p_patch ->> 'eqcr_id', '')::uuid;
    if v_eqcr is not null and not public.user_in_unit(v_eqcr, v_unit) then
      raise exception 'The EQCR reviewer must be an active firm user in this unit';
    end if;
    if exists (select 1 from public.engagement_team where engagement_id = p_engagement_id and user_id = v_eqcr) then
      raise exception 'The EQCR reviewer must be independent of the engagement team';
    end if;
  end if;

  if p_patch ? 'planned_start' then
    update public.engagements set planned_start = v_start where id = p_engagement_id;
  end if;
  update public.engagement_plans set
    planned_end    = v_end,
    fee            = case when p_patch ? 'fee' then nullif(p_patch ->> 'fee', '')::numeric else fee end,
    fee_status     = case when p_patch ? 'fee_status' then p_patch ->> 'fee_status' else fee_status end,
    payment_date   = case when p_patch ? 'payment_date' then nullif(p_patch ->> 'payment_date', '')::date else payment_date end,
    file_status    = case when p_patch ? 'file_status' then p_patch ->> 'file_status' else file_status end,
    qc_status      = case when p_patch ? 'qc_status' then p_patch ->> 'qc_status'
                          when v_eqcr is not null and qc_status = 'not_required' then 'pending' else qc_status end,
    on_hold        = case when p_patch ? 'on_hold' then (p_patch ->> 'on_hold')::boolean else on_hold end,
    status_comment = case when p_patch ? 'status_comment' then nullif(trim(p_patch ->> 'status_comment'), '') else status_comment end,
    eqcr_id        = case when p_patch ? 'eqcr_id' then v_eqcr else eqcr_id end,
    updated_by = auth.uid(), updated_at = now()
  where engagement_id = p_engagement_id;
  if v_eqcr is not null then
    perform public.notify(v_eqcr, 'role_assigned', 'You are the EQCR reviewer: ' || e.name,
      public.actor_name(auth.uid()) || ' named you the engagement quality reviewer on ' || e.code || '.', e.id)
    from public.engagements e where e.id = p_engagement_id;
  end if;
end $$;

/* Rename, transfer and delete need an admin. An admin's own request applies at
   once; anyone else on the team sends it for approval. */
create table public.engagement_change_requests (
  id             uuid primary key default gen_random_uuid(),
  engagement_id  uuid not null references public.engagements (id) on delete cascade,
  kind           text not null check (kind in ('rename', 'delete', 'transfer_partner', 'transfer_manager')),
  payload        jsonb not null default '{}'::jsonb,
  reason         text not null check (length(trim(reason)) > 0),
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by   uuid not null references public.profiles (id),
  requested_at   timestamptz not null default now(),
  decided_by     uuid references public.profiles (id),
  decided_at     timestamptz,
  decision_note  text
);
create unique index engagement_change_one_pending_uq on public.engagement_change_requests (engagement_id, kind) where status = 'pending';

create or replace function public.apply_engagement_change(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from public.engagement_change_requests where id = p_id;
  if r.kind = 'rename' then
    perform set_config('app.engagement_change', 'on', true);
    update public.engagements set name = trim(r.payload ->> 'name') where id = r.engagement_id;
    perform set_config('app.engagement_change', '', true);
  elsif r.kind = 'delete' then
    /* Soft delete: audit records are kept, everyone stops seeing it, and the
       same client and period can be created again. */
    update public.engagements set deleted_at = now(), deleted_by = auth.uid() where id = r.engagement_id;
    update public.client_allocations set engagement_id = null where engagement_id = r.engagement_id;
    update public.proposals set engagement_id = null where engagement_id = r.engagement_id;
  else
    perform public.apply_engagement_role(r.engagement_id, (r.payload ->> 'user_id')::uuid, replace(r.kind, 'transfer_', ''));
  end if;
end $$;

create or replace function public.request_engagement_change(p_engagement_id uuid, p_kind text, p_payload jsonb, p_reason text)
returns text language plpgsql security definer set search_path = public as $$
declare v_eng record; v_id uuid; v_admin boolean; u uuid;
begin
  select * into v_eng from public.engagements where id = p_engagement_id and deleted_at is null;
  v_admin := public.can_manage_planning(v_eng.unit_id);
  if v_eng.id is null or not (v_admin or public.is_engagement_team(p_engagement_id)) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  if v_eng.locked_at is not null then raise exception 'This engagement is locked. An admin must unlock it first.'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'Give a reason'; end if;
  if p_kind = 'rename' and coalesce(length(trim(p_payload ->> 'name')), 0) not between 3 and 160 then
    raise exception 'Enter the new name (3 to 160 characters)';
  end if;
  if p_kind in ('transfer_partner', 'transfer_manager') and not public.user_in_unit((p_payload ->> 'user_id')::uuid, v_eng.unit_id) then
    raise exception 'Choose an active person in this unit';
  end if;
  if exists (select 1 from public.engagement_change_requests where engagement_id = p_engagement_id and kind = p_kind and status = 'pending') then
    raise exception 'The same request is already waiting for approval';
  end if;
  insert into public.engagement_change_requests (engagement_id, kind, payload, reason, requested_by, status, decided_by, decided_at)
  values (p_engagement_id, p_kind, coalesce(p_payload, '{}'::jsonb), trim(p_reason), auth.uid(),
          case when v_admin then 'approved' else 'pending' end,
          case when v_admin then auth.uid() end, case when v_admin then now() end)
  returning id into v_id;
  if v_admin then
    perform public.apply_engagement_change(v_id);
    return 'approved';
  end if;
  for u in select * from public.planning_admins(v_eng.unit_id) loop
    perform public.notify_link(u, 'change_requested', 'Approval needed: ' || replace(p_kind, '_', ' ') || ' on ' || v_eng.code,
      public.actor_name(auth.uid()) || ': ' || trim(p_reason), '/dashboard/engagements?view=requests', v_eng.id);
  end loop;
  return 'pending';
end $$;

create or replace function public.decide_engagement_change(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r record; v_eng record;
begin
  select * into r from public.engagement_change_requests where id = p_id for update;
  select * into v_eng from public.engagements where id = r.engagement_id;
  if r.id is null or not public.can_manage_planning(v_eng.unit_id) then
    raise exception 'Only an admin can decide this request' using errcode = '42501';
  end if;
  if r.status <> 'pending' then raise exception 'This request has already been decided'; end if;
  if p_approve and v_eng.locked_at is not null then raise exception 'This engagement is locked. Unlock it first.'; end if;
  update public.engagement_change_requests
  set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
      decision_note = nullif(trim(p_note), '')
  where id = p_id;
  if p_approve then perform public.apply_engagement_change(p_id); end if;
  perform public.notify_link(r.requested_by, 'change_decided',
    case when p_approve then 'Approved: ' else 'Not approved: ' end || replace(r.kind, '_', ' ') || ' on ' || v_eng.code,
    coalesce(nullif(trim(p_note), ''), 'Decided by ' || public.actor_name(auth.uid())),
    case when p_approve and r.kind = 'delete' then '/dashboard/engagements' else '/engagements/' || v_eng.id end,
    case when p_approve and r.kind = 'delete' then null else v_eng.id end);
end $$;

/* ---------------------------------------------------------------------------
   5. Allocation, proposals, teams, leave
   --------------------------------------------------------------------------- */
alter table public.clients
  add column is_pie                 boolean not null default false,
  add column has_foreign_affiliate  boolean not null default false,
  add column affiliate_location     text,
  add column industry_id            uuid references public.industries (id) on delete set null;

create table public.client_allocations (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null references public.clients (id) on delete cascade,
  unit_id        uuid not null references public.units (id),
  year           int not null check (year between 2000 and 2100),
  partner_id     uuid references public.profiles (id) on delete set null,
  manager_id     uuid references public.profiles (id) on delete set null,
  lead_id        uuid references public.profiles (id) on delete set null,
  member_ids     uuid[] not null default '{}',
  fee            numeric(16,2) check (fee is null or fee >= 0),
  quarter        smallint check (quarter between 1 and 4),
  starts_on      date,
  ends_on        date,
  engagement_id  uuid references public.engagements (id) on delete set null,
  updated_by     uuid references public.profiles (id) on delete set null,
  updated_at     timestamptz not null default now(),
  unique (client_id, unit_id, year),
  check (starts_on is null or ends_on is null or starts_on <= ends_on)
);

create or replace function public.save_client_allocation(p_client_id uuid, p_unit_id uuid, p_year int, p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_ids uuid[]; v_bad uuid; v_members uuid[];
begin
  if not public.can_manage_planning(p_unit_id) then
    raise exception 'Only an admin can change the allocation' using errcode = '42501';
  end if;
  v_members := coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'member_ids', '[]'::jsonb))::uuid), '{}');
  v_ids := array_remove(v_members || array[nullif(p ->> 'partner_id', '')::uuid, nullif(p ->> 'manager_id', '')::uuid,
                                           nullif(p ->> 'lead_id', '')::uuid], null);
  select x into v_bad from unnest(v_ids) x where not public.user_in_unit(x, p_unit_id) limit 1;
  if v_bad is not null then raise exception '% does not belong to this unit', public.actor_name(v_bad); end if;
  if cardinality(v_ids) <> (select count(distinct x) from unnest(v_ids) x) then
    raise exception 'Each person can hold only one role on a client';
  end if;
  update public.clients set
    is_pie = coalesce((p ->> 'is_pie')::boolean, is_pie),
    has_foreign_affiliate = coalesce((p ->> 'has_foreign_affiliate')::boolean, has_foreign_affiliate),
    affiliate_location = case when p ? 'affiliate_location' then nullif(trim(p ->> 'affiliate_location'), '') else affiliate_location end,
    industry_id = case when p ? 'industry_id' then nullif(p ->> 'industry_id', '')::uuid else industry_id end
  where id = p_client_id;
  insert into public.client_allocations (client_id, unit_id, year, partner_id, manager_id, lead_id, member_ids, fee, quarter,
                                         starts_on, ends_on, updated_by)
  values (p_client_id, p_unit_id, p_year, nullif(p ->> 'partner_id', '')::uuid, nullif(p ->> 'manager_id', '')::uuid,
          nullif(p ->> 'lead_id', '')::uuid, v_members, nullif(p ->> 'fee', '')::numeric, nullif(p ->> 'quarter', '')::smallint,
          nullif(p ->> 'starts_on', '')::date, nullif(p ->> 'ends_on', '')::date, auth.uid())
  on conflict (client_id, unit_id, year) do update set
    partner_id = excluded.partner_id, manager_id = excluded.manager_id, lead_id = excluded.lead_id,
    member_ids = excluded.member_ids, fee = excluded.fee, quarter = excluded.quarter,
    starts_on = excluded.starts_on, ends_on = excluded.ends_on, updated_by = auth.uid(), updated_at = now()
  returning id into v_id;
  return v_id;
end $$;

create table public.proposal_stages (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  is_won      boolean not null default false,
  is_active   boolean not null default true,
  sort_order  int not null default 0
);
create unique index proposal_stages_name_uq on public.proposal_stages (lower(name));
insert into public.proposal_stages (name, is_won, sort_order) values
  ('Preparing proposal', false, 10), ('Proposal sent, awaiting response', false, 20), ('Approach letter sent', false, 30),
  ('Engaged', true, 40), ('Assigned', true, 50);

create sequence public.proposals_serial_seq;
create table public.proposals (
  id             uuid primary key default gen_random_uuid(),
  serial_no      int not null default nextval('public.proposals_serial_seq') unique,
  unit_id        uuid not null references public.units (id),
  entity_name    text not null check (length(trim(entity_name)) between 2 and 200),
  stage_id       uuid not null references public.proposal_stages (id),
  industry_id    uuid references public.industries (id) on delete set null,
  manager_id     uuid references public.profiles (id) on delete set null,
  target_fee     numeric(16,2) check (target_fee is null or target_fee >= 0),
  referral       text,
  notes          text,
  client_id      uuid references public.clients (id) on delete set null,
  engagement_id  uuid references public.engagements (id) on delete set null,
  is_closed      boolean not null default false,
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
alter sequence public.proposals_serial_seq owned by public.proposals.serial_no;
create trigger proposals_updated_at before update on public.proposals for each row execute function public.tg_set_updated_at();

create or replace function public.can_edit_proposal(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.can_manage_planning(unit_id) or (manager_id = auth.uid() and public.in_unit(unit_id))
                   from public.proposals where id = p_id), false)
$$;

/* Create or update a prospect. Reaching a won stage carries it over to a live
   client, reusing the client if the register already has that name. */
create or replace function public.save_proposal(p_id uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_unit uuid := nullif(p ->> 'unit_id', '')::uuid; v record; v_client uuid; v_won boolean; v_mgr uuid;
begin
  select * into v from public.proposals where id = p_id for update;
  if p_id is null then
    if not public.can_manage_planning(v_unit) then raise exception 'Only an admin can add a prospect' using errcode = '42501'; end if;
  else
    if not public.can_edit_proposal(p_id) then
      raise exception 'Only an admin or the allocated manager can change this prospect' using errcode = '42501';
    end if;
    v_unit := v.unit_id;
    /* The allocated manager works the prospect; only an admin reallocates it. */
    if p ? 'manager_id' and nullif(p ->> 'manager_id', '')::uuid is distinct from v.manager_id and not public.can_manage_planning(v_unit) then
      raise exception 'Only an admin can change the allocated manager' using errcode = '42501';
    end if;
  end if;
  v_mgr := nullif(p ->> 'manager_id', '')::uuid;
  if v_mgr is not null and not public.user_in_unit(v_mgr, v_unit) then raise exception 'The manager must belong to this unit'; end if;

  if p_id is null then
    insert into public.proposals (unit_id, entity_name, stage_id, industry_id, manager_id, target_fee, referral, notes, created_by)
    values (v_unit, trim(p ->> 'entity_name'),
            coalesce(nullif(p ->> 'stage_id', '')::uuid, (select id from public.proposal_stages where is_active order by sort_order limit 1)),
            nullif(p ->> 'industry_id', '')::uuid, v_mgr, nullif(p ->> 'target_fee', '')::numeric,
            nullif(trim(p ->> 'referral'), ''), nullif(trim(p ->> 'notes'), ''), auth.uid())
    returning id into v_id;
  else
    update public.proposals set
      entity_name = case when p ? 'entity_name' then trim(p ->> 'entity_name') else entity_name end,
      stage_id    = case when p ? 'stage_id' then (p ->> 'stage_id')::uuid else stage_id end,
      industry_id = case when p ? 'industry_id' then nullif(p ->> 'industry_id', '')::uuid else industry_id end,
      manager_id  = case when p ? 'manager_id' then v_mgr else manager_id end,
      target_fee  = case when p ? 'target_fee' then nullif(p ->> 'target_fee', '')::numeric else target_fee end,
      referral    = case when p ? 'referral' then nullif(trim(p ->> 'referral'), '') else referral end,
      notes       = case when p ? 'notes' then nullif(trim(p ->> 'notes'), '') else notes end,
      is_closed   = case when p ? 'is_closed' then (p ->> 'is_closed')::boolean else is_closed end
    where id = p_id;
  end if;
  if v_mgr is not null and (p_id is null or v_mgr is distinct from v.manager_id) then
    perform public.notify_link(v_mgr, 'proposal_assigned', 'Prospect allocated to you: ' || trim(coalesce(p ->> 'entity_name', v.entity_name)),
      public.actor_name(auth.uid()) || ' asked you to pursue this prospect.', '/dashboard/proposals');
  end if;

  select s.is_won into v_won from public.proposals x join public.proposal_stages s on s.id = x.stage_id where x.id = v_id;
  select * into v from public.proposals where id = v_id;
  if v_won and v.client_id is null then
    select id into v_client from public.clients where lower(name) = lower(v.entity_name);
    if v_client is null then
      insert into public.clients (source, name, industry, industry_id)
      values ('manual', v.entity_name, (select name from public.industries where id = v.industry_id), v.industry_id)
      returning id into v_client;
    end if;
    update public.proposals set client_id = v_client where id = v_id;
  end if;
  return v_id;
end $$;

create table public.teams (
  id          uuid primary key default gen_random_uuid(),
  unit_id     uuid not null references public.units (id),
  name        text not null check (length(trim(name)) between 2 and 80),
  lead_id     uuid not null references public.profiles (id),
  member_ids  uuid[] not null default '{}',
  is_active   boolean not null default true,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create unique index teams_name_uq on public.teams (unit_id, lower(name)) where is_active;

create or replace function public.tg_team_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_bad uuid;
begin
  new.member_ids := coalesce(array(select distinct x from unnest(new.member_ids) x where x is not null and x <> new.lead_id), '{}');
  if new.is_active then
    select x into v_bad from unnest(new.member_ids || new.lead_id) x where not public.user_in_unit(x, new.unit_id) limit 1;
    if v_bad is not null then raise exception '% does not belong to this unit', public.actor_name(v_bad); end if;
  end if;
  return new;
end $$;
create trigger teams_guard before insert or update on public.teams for each row execute function public.tg_team_guard();

create table public.staff_leave (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  starts_on   date not null,
  ends_on     date not null,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  check (starts_on <= ends_on)
);
create index staff_leave_dates_idx on public.staff_leave (user_id, starts_on, ends_on);

create or replace function public.tg_leave_overlap()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.staff_leave l where l.user_id = new.user_id and l.id <> new.id
             and daterange(l.starts_on, l.ends_on, '[]') && daterange(new.starts_on, new.ends_on, '[]')) then
    raise exception 'These dates overlap leave already entered for this person';
  end if;
  return new;
end $$;
create trigger staff_leave_overlap before insert or update on public.staff_leave for each row execute function public.tg_leave_overlap();

create or replace function public.can_edit_leave_of(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_staff() and (p_user = auth.uid() or (public.has_app_permission('manage_planning') and public.shares_unit_with(p_user)))
$$;

/* Staff level and units. Admins can only hand out units they belong to. */
create or replace function public.set_staff_profile(p_user uuid, p_level text, p_unit_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare v_live int; v_blocked uuid;
begin
  if not (public.has_app_permission('manage_users') or public.has_app_permission('manage_planning')) then
    raise exception 'Only an admin can change staff levels and units' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user and app_role in ('super_admin', 'admin', 'staff')) then
    raise exception 'That person is not a firm user';
  end if;
  if coalesce(cardinality(p_unit_ids), 0) = 0 then raise exception 'Choose at least one unit'; end if;
  select x.unit_id into v_blocked from (
    (select unnest(p_unit_ids) as unit_id except select unit_id from public.profile_units where user_id = p_user)
    union all
    (select unit_id from public.profile_units where user_id = p_user except select unnest(p_unit_ids))
  ) x where not public.in_unit(x.unit_id) limit 1;
  if v_blocked is not null then
    raise exception 'You can only add or remove units you belong to' using errcode = '42501';
  end if;
  select count(*) into v_live from public.engagement_team t join public.engagements e on e.id = t.engagement_id
  where t.user_id = p_user and e.deleted_at is null and e.status not in ('completed', 'archived') and not (e.unit_id = any(p_unit_ids));
  if v_live > 0 and public.user_app_role(p_user) <> 'super_admin' then
    raise exception 'This person is on % live engagement(s) in a unit you are removing. Take them off those teams first.', v_live;
  end if;
  update public.profiles set staff_level = nullif(p_level, '') where id = p_user;
  delete from public.profile_units where user_id = p_user and not (unit_id = any(p_unit_ids));
  insert into public.profile_units (user_id, unit_id, added_by) select p_user, x, auth.uid() from unnest(p_unit_ids) x
  on conflict do nothing;
end $$;

/* Who is away between two dates, and how many live engagements each carries. */
create or replace function public.staff_availability(p_unit_id uuid, p_from date, p_to date)
returns table (user_id uuid, leave_from date, leave_to date, live_engagements int)
language sql stable security definer set search_path = public as $$
  select p.id, l.starts_on, l.ends_on,
         (select count(*)::int from public.engagement_team t join public.engagements e on e.id = t.engagement_id
          where t.user_id = p.id and e.deleted_at is null and e.status not in ('completed', 'archived'))
  from public.profiles p
  join public.profile_units pu on pu.user_id = p.id and pu.unit_id = p_unit_id
  left join lateral (
    select s.starts_on, s.ends_on from public.staff_leave s
    where s.user_id = p.id and s.starts_on <= coalesce(p_to, p_from) and s.ends_on >= p_from
    order by s.starts_on limit 1) l on true
  where public.in_unit(p_unit_id) and p.is_active and p.app_role in ('super_admin', 'admin', 'staff')
$$;

/* ---------------------------------------------------------------------------
   6. The one create flow
   --------------------------------------------------------------------------- */
create or replace function public.create_dashboard_engagement(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_unit uuid; v_year int; v_eqcr uuid := nullif(p ->> 'eqcr_id', '')::uuid; v_stage uuid;
begin
  v_id := public.create_engagement(
    (p ->> 'client_id')::uuid, (p ->> 'engagement_type_id')::uuid, p ->> 'name',
    nullif(p ->> 'period_start', '')::date, (p ->> 'period_end')::date, nullif(p ->> 'lead_id', '')::uuid,
    array(select jsonb_array_elements_text(coalesce(p -> 'master_item_ids', '[]'::jsonb))::uuid),
    nullif(p ->> 'default_due_date', '')::date, coalesce(p -> 'team', '[]'::jsonb),
    nullif(p ->> 'planned_start', '')::date, nullif(p ->> 'documents_due', '')::date, nullif(p ->> 'report_due', '')::date,
    case when p ? 'client_contact_ids' then array(select jsonb_array_elements_text(p -> 'client_contact_ids')::uuid) end);
  select unit_id, extract(year from period_end)::int into v_unit, v_year from public.engagements where id = v_id;
  if nullif(p ->> 'planned_end', '')::date < nullif(p ->> 'planned_start', '')::date then
    raise exception 'The end date cannot be before the start date';
  end if;
  if v_eqcr is not null then
    if not public.user_in_unit(v_eqcr, v_unit) then raise exception 'The EQCR reviewer must be an active firm user in this unit'; end if;
    if exists (select 1 from public.engagement_team where engagement_id = v_id and user_id = v_eqcr) then
      raise exception 'The EQCR reviewer must be independent of the engagement team';
    end if;
  end if;
  update public.engagement_plans set
    planned_end = nullif(p ->> 'planned_end', '')::date, fee = nullif(p ->> 'fee', '')::numeric, eqcr_id = v_eqcr,
    qc_status = case when v_eqcr is null then 'not_required' else 'pending' end, updated_by = auth.uid()
  where engagement_id = v_id;
  update public.client_allocations set engagement_id = v_id
  where client_id = (p ->> 'client_id')::uuid and unit_id = v_unit and year = v_year and engagement_id is null;
  select id into v_stage from public.proposal_stages where is_won and is_active order by sort_order desc limit 1;
  update public.proposals set engagement_id = v_id, stage_id = coalesce(v_stage, stage_id)
  where client_id = (p ->> 'client_id')::uuid and unit_id = v_unit and engagement_id is null and not is_closed;
  return v_id;
end $$;

/* ---------------------------------------------------------------------------
   7. Register: financial year, plus the half-year the work falls in. Work not
      finished in its half-year rolls forward to the current one.
   --------------------------------------------------------------------------- */
create or replace view public.v_engagement_register with (security_invoker = on) as
select e.id, e.code, e.name, e.status, e.unit_id, e.client_id, c.name as client_name, c.is_pie,
       e.engagement_type_id, t.name as type_name, extract(year from e.period_end)::int as fy,
       e.period_start, e.period_end, e.planned_start, p.planned_end, e.report_due, e.locked_at, e.lead_id,
       p.fee, p.fee_status, p.payment_date, p.file_status, p.qc_status, p.eqcr_id, coalesce(p.on_hold, false) as on_hold, p.status_comment,
       r.year as work_year, r.half as work_half, r.quarter as work_quarter, r.rolled as rolled_over,
       e.created_at
from public.engagements e
join public.clients c on c.id = e.client_id
join public.engagement_types t on t.id = e.engagement_type_id
left join public.engagement_plans p on p.engagement_id = e.id
cross join lateral (
  select coalesce(e.planned_start, e.created_at::date) as d, date_trunc('quarter', public.lagos_today())::date as q_now,
         e.status not in ('completed', 'archived') as open) b
cross join lateral (
  select case when b.open and b.d < b.q_now then b.q_now else b.d end as d, b.open and date_trunc('quarter', b.d) < b.q_now as rolled) x
cross join lateral (
  select extract(year from x.d)::int as year, case when extract(month from x.d) <= 6 then 1 else 2 end as half,
         extract(quarter from x.d)::int as quarter, x.rolled) r
where e.deleted_at is null;

/* ---------------------------------------------------------------------------
   Row level security, privileges, audit
   --------------------------------------------------------------------------- */
do $$
declare t text;
begin
  foreach t in array array['units', 'industries', 'profile_units', 'engagement_plans', 'engagement_change_requests',
                           'client_allocations', 'proposal_stages', 'proposals', 'teams', 'staff_leave'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
revoke all on public.v_engagement_register from anon, authenticated;
grant select on public.v_engagement_register to authenticated;
grant insert, update on public.units, public.industries, public.proposal_stages, public.teams to authenticated;
grant insert, delete on public.staff_leave to authenticated;

create policy units_select on public.units for select to authenticated using (public.is_staff());
create policy units_ins on public.units for insert to authenticated with check (public.is_super_admin());
create policy units_upd on public.units for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
create policy industries_select on public.industries for select to authenticated using (public.is_staff());
create policy industries_ins on public.industries for insert to authenticated with check (public.is_super_admin());
create policy industries_upd on public.industries for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
create policy proposal_stages_select on public.proposal_stages for select to authenticated using (public.is_staff());
create policy proposal_stages_ins on public.proposal_stages for insert to authenticated with check (public.has_app_permission('manage_planning'));
create policy proposal_stages_upd on public.proposal_stages for update to authenticated
  using (public.has_app_permission('manage_planning')) with check (public.has_app_permission('manage_planning'));
create policy profile_units_select on public.profile_units for select to authenticated using (user_id = auth.uid() or public.in_unit(unit_id));
create policy plans_select on public.engagement_plans for select to authenticated using (
  public.is_engagement_team(engagement_id) or eqcr_id = auth.uid()
  or (public.is_engagement_member(engagement_id)
      and public.can_view_planning((select e.unit_id from public.engagements e where e.id = engagement_id))));
create policy changes_select on public.engagement_change_requests for select to authenticated using (
  public.is_staff() and (requested_by = auth.uid() or public.is_engagement_team(engagement_id)
  or public.can_manage_planning((select e.unit_id from public.engagements e where e.id = engagement_id))));
create policy allocations_select on public.client_allocations for select to authenticated using (public.can_view_planning(unit_id));
create policy proposals_select on public.proposals for select to authenticated using (
  public.can_view_planning(unit_id) or (manager_id = auth.uid() and public.in_unit(unit_id)));
create policy teams_select on public.teams for select to authenticated using (public.in_unit(unit_id));
create policy teams_ins on public.teams for insert to authenticated with check (public.can_manage_planning(unit_id));
create policy teams_upd on public.teams for update to authenticated using (public.can_manage_planning(unit_id)) with check (public.can_manage_planning(unit_id));
create policy leave_select on public.staff_leave for select to authenticated using (user_id = auth.uid() or public.shares_unit_with(user_id));
create policy leave_ins on public.staff_leave for insert to authenticated with check (public.can_edit_leave_of(user_id));
create policy leave_del on public.staff_leave for delete to authenticated using (public.can_edit_leave_of(user_id));

do $$
declare t text;
begin
  foreach t in array array['units', 'industries', 'engagement_change_requests', 'client_allocations', 'proposal_stages', 'proposals',
                           'teams', 'staff_leave'] loop
    execute format('create trigger audit_%s after insert or update or delete on public.%I for each row execute function public.tg_audit_row(%L)', t, t, t);
  end loop;
end $$;

/* Interim audit, with the statutory audit checklist (existing databases; the
   seed does the same for new ones). */
insert into public.engagement_types (code, name, code_prefix, sort_order, unit_id)
select 'INT', 'Interim audit', 'IN', t.sort_order + 1, t.unit_id from public.engagement_types t where t.code = 'SA'
on conflict (code) do nothing;
insert into public.master_item_engagement_types (master_item_id, engagement_type_id)
select x.master_item_id, ia.id from public.master_item_engagement_types x
join public.engagement_types sa on sa.id = x.engagement_type_id and sa.code = 'SA'
join public.engagement_types ia on ia.code = 'INT'
on conflict do nothing;

revoke execute on function
  public.tg_profile_default_unit(), public.user_in_unit(uuid, uuid), public.user_can_manage_planning(uuid, uuid),
  public.tg_engagement_unit_default(), public.tg_engagement_plan_create(), public.tg_engagement_rules(), public.tg_engagement_locked(),
  public.tg_team_guard(), public.tg_leave_overlap(), public.notify_link(uuid, text, text, text, text, uuid),
  public.planning_admins(uuid), public.apply_engagement_role(uuid, uuid, text), public.apply_engagement_change(uuid),
  public.in_unit(uuid), public.shares_unit_with(uuid), public.can_manage_planning(uuid), public.can_view_planning(uuid),
  public.default_field_permissions(), public.is_engagement_eqcr(uuid), public.can_edit_engagement_field(uuid, text),
  public.set_engagement_lock(uuid, boolean), public.update_engagement_plan(uuid, jsonb),
  public.request_engagement_change(uuid, text, jsonb, text), public.decide_engagement_change(uuid, boolean, text),
  public.save_client_allocation(uuid, uuid, int, jsonb), public.can_edit_proposal(uuid), public.save_proposal(uuid, jsonb),
  public.can_edit_leave_of(uuid), public.set_staff_profile(uuid, text, uuid[]), public.staff_availability(uuid, date, date),
  public.create_dashboard_engagement(jsonb)
from public, anon, authenticated;
grant execute on function
  public.in_unit(uuid), public.shares_unit_with(uuid), public.can_manage_planning(uuid), public.can_view_planning(uuid),
  public.default_field_permissions(), public.is_engagement_eqcr(uuid), public.can_edit_engagement_field(uuid, text),
  public.set_engagement_lock(uuid, boolean), public.update_engagement_plan(uuid, jsonb),
  public.request_engagement_change(uuid, text, jsonb, text), public.decide_engagement_change(uuid, boolean, text),
  public.save_client_allocation(uuid, uuid, int, jsonb), public.can_edit_proposal(uuid), public.save_proposal(uuid, jsonb),
  public.can_edit_leave_of(uuid), public.set_staff_profile(uuid, text, uuid[]), public.staff_availability(uuid, date, date),
  public.create_dashboard_engagement(jsonb)
to authenticated;
