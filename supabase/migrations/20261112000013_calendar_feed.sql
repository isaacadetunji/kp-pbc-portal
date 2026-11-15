-- =============================================================================
-- Kreston Pedabo Bridge — 0013 Personal calendar subscription feed
--
-- Each person gets ONE secret, URL-safe token on their profile. A public
-- (token-gated) route serves an ICS/webcal feed of every engagement date they
-- can see, so they can subscribe once in Outlook and let it auto-refresh.
--
-- One-directional (Bridge -> Outlook). No Azure, no OAuth.
--
-- SECURITY: the feed route has NO session, so it cannot use can_view_engagement()
-- (which reads auth.uid()). Access is recomputed here directly from the token ->
-- user_id, mirroring the canonical model: firm-side team membership
-- (engagement_team) UNION client access (engagement_client_access ->
-- client_contacts). A bad/empty token resolves to no user and yields zero rows,
-- so nothing leaks. Every branch is filtered by the resolved v_uid.
--
-- Idempotent; safe to re-run. No min()/max() over uuid.
-- =============================================================================

set client_min_messages = warning;

-- -----------------------------------------------------------------------------
-- 1. The per-person secret token column
-- -----------------------------------------------------------------------------
alter table public.profiles add column if not exists calendar_feed_token text unique;

-- -----------------------------------------------------------------------------
-- 2. Token lifecycle (the signed-in user mints / rotates their own token).
--    URL-safe token: base64 of 24 random bytes, +/ -> -_ and = stripped
--    (translate's 'to' string is shorter than 'from', so '=' is deleted).
-- -----------------------------------------------------------------------------
create or replace function public.my_calendar_feed_token()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_token text;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select calendar_feed_token into v_token from public.profiles where id = v_uid;
  if v_token is null then
    v_token := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_');
    update public.profiles set calendar_feed_token = v_token where id = v_uid;
  end if;
  return v_token;
end $$;

create or replace function public.reset_my_calendar_feed_token()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_token text;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  v_token := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_');
  update public.profiles set calendar_feed_token = v_token where id = v_uid;
  return v_token;
end $$;

grant execute on function public.my_calendar_feed_token() to authenticated;
grant execute on function public.reset_my_calendar_feed_token() to authenticated;

-- -----------------------------------------------------------------------------
-- 3. The feed itself. Resolves the token to a user, then returns only that
--    user's engagement dates. Called by the route via the service role; the
--    token is the sole gate.
-- -----------------------------------------------------------------------------
create or replace function public.calendar_feed(p_token text)
returns table (
  uid         text,
  summary     text,
  description text,
  starts_on   date,
  ends_on     date,
  kind        text
)
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_uid uuid;
begin
  -- Resolve the token. A missing/blank/unknown token -> no user -> zero rows.
  if p_token is null or length(p_token) < 8 then
    return;
  end if;
  select p.id into v_uid
  from public.profiles p
  where p.calendar_feed_token = p_token and p.is_active;
  if v_uid is null then
    return;
  end if;

  return query
  with my_eng as (
    -- firm-side team membership
    select et.engagement_id, true as is_team
    from public.engagement_team et
    where et.user_id = v_uid
    union
    -- client access (not revoked)
    select a.engagement_id, false as is_team
    from public.engagement_client_access a
    join public.client_contacts c on c.id = a.contact_id
    where c.user_id = v_uid and a.revoked_at is null
  ),
  eng_access as (
    select m.engagement_id, bool_or(m.is_team) as is_team
    from my_eng m
    group by m.engagement_id
  )
  -- (a) EVENTS: team members see all; everyone else only client-visible ones.
  select ('event-' || e.id || '@kp-bridge')::text,
         ('[' || eng.code || '] ' || e.title)::text,
         (coalesce(e.notes, '') || ' — ' || eng.name)::text,
         e.starts_on,
         e.ends_on,
         e.kind::text
  from public.engagement_events e
  join eng_access ea on ea.engagement_id = e.engagement_id
  join public.engagements eng on eng.id = e.engagement_id
  where ea.is_team or e.visible_to_client

  union all
  -- (b) MILESTONES — planned start: firm-side team members only.
  select ('eng-' || eng.id || '-planned@kp-bridge')::text,
         ('[' || eng.code || '] Planned start')::text,
         eng.name::text,
         eng.planned_start,
         null::date,
         'milestone'::text
  from public.engagements eng
  join eng_access ea on ea.engagement_id = eng.id
  where eng.planned_start is not null and ea.is_team

  union all
  -- documents due: everyone on the engagement.
  select ('eng-' || eng.id || '-docsdue@kp-bridge')::text,
         ('[' || eng.code || '] Documents due')::text,
         eng.name::text,
         eng.documents_due,
         null::date,
         'deadline'::text
  from public.engagements eng
  join eng_access ea on ea.engagement_id = eng.id
  where eng.documents_due is not null

  union all
  -- report due: everyone on the engagement.
  select ('eng-' || eng.id || '-reportdue@kp-bridge')::text,
         ('[' || eng.code || '] Report due')::text,
         eng.name::text,
         eng.report_due,
         null::date,
         'deadline'::text
  from public.engagements eng
  join eng_access ea on ea.engagement_id = eng.id
  where eng.report_due is not null

  union all
  -- (c) ASSIGNED ITEM DEADLINES: items assigned to this user, still open.
  select ('item-' || ri.id || '@kp-bridge')::text,
         ('[' || eng.code || '] ' || ri.title || ' — due')::text,
         eng.name::text,
         ri.due_date,
         null::date,
         'deadline'::text
  from public.request_items ri
  join public.request_item_assignees a on a.request_item_id = ri.id and a.user_id = v_uid
  join eng_access ea on ea.engagement_id = ri.engagement_id
  join public.engagements eng on eng.id = ri.engagement_id
  where ri.due_date is not null and ri.status in ('requested', 'queried')

  order by 4;  -- starts_on (positional: avoids OUT-param name ambiguity)
end $$;

-- The route calls this with the service role; grant to authenticated + anon so
-- the security model is explicit (the token, not the DB role, is the gate).
grant execute on function public.calendar_feed(text) to authenticated, anon;
