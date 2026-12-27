-- 0014  Waived items must not count toward the requested / outstanding totals.
--
-- Before this, v_engagement_progress and v_folder_progress counted an item as
-- "applicable" whenever its status was not 'not_applicable'. A waived item keeps
-- its status (it only sets is_waived = true), so waiving never lowered the
-- requested or applicable count: requesting 10 and waiving 1 still showed 10.
--
-- Fix: exclude is_waived from every count that drives a displayed total or a
-- percentage denominator, so a waiver drops the item out of "requested",
-- "applicable", "to provide", "overdue" and the provided / submitted meters
-- (10 becomes 9) on both the team and client views. The critical-items measure
-- still treats a waived critical item as satisfied, which is unchanged.
--
-- Column names, types and order are identical to the originals, so
-- create or replace view is valid and existing grants are preserved.

create or replace view public.v_engagement_progress
with (security_invoker = on) as
select
  e.id as engagement_id,
  count(ri.id)::int                                                                      as total_items,
  count(ri.id) filter (where ri.status <> 'not_applicable' and not ri.is_waived)::int     as applicable_items,
  count(ri.id) filter (where ri.status = 'accepted' and not ri.is_waived)::int            as accepted_items,
  count(ri.id) filter (where ri.status in ('submitted','under_review','accepted') and not ri.is_waived)::int as submitted_items,
  count(ri.id) filter (where ri.status in ('submitted','under_review') and not ri.is_waived)::int as awaiting_review_items,
  count(ri.id) filter (where ri.status = 'queried' and not ri.is_waived)::int             as queried_items,
  count(ri.id) filter (where ri.status = 'requested' and not ri.is_waived)::int           as requested_items,
  count(ri.id) filter (where ri.status = 'not_applicable')::int                           as na_items,
  count(ri.id) filter (where ri.status in ('requested','queried') and not ri.is_waived and ri.due_date < public.lagos_today())::int as overdue_items,
  count(ri.id) filter (where ri.is_critical)::int                                         as critical_total,
  count(ri.id) filter (where ri.is_critical and (ri.status = 'accepted' or ri.is_waived))::int as critical_satisfied,
  count(ri.id) filter (where ri.is_critical and not ri.is_waived and ri.status in ('submitted','under_review','accepted'))::int as critical_submitted,
  case when count(ri.id) filter (where ri.status <> 'not_applicable' and not ri.is_waived) = 0 then 0
       else round(100.0 * count(ri.id) filter (where ri.status = 'accepted' and not ri.is_waived)
                  / count(ri.id) filter (where ri.status <> 'not_applicable' and not ri.is_waived), 1) end   as pct_provided,
  case when count(ri.id) filter (where ri.status <> 'not_applicable' and not ri.is_waived) = 0 then 0
       else round(100.0 * count(ri.id) filter (where ri.status in ('submitted','under_review','accepted') and not ri.is_waived)
                  / count(ri.id) filter (where ri.status <> 'not_applicable' and not ri.is_waived), 1) end   as pct_submitted,
  case when count(ri.id) filter (where ri.is_critical) = 0 then null
       else round(100.0 * count(ri.id) filter (where ri.is_critical and (ri.status = 'accepted' or ri.is_waived))
                  / count(ri.id) filter (where ri.is_critical), 1) end                  as pct_critical,
  case when e.pre_engagement_at is null then null
       else (coalesce(e.decided_at, now())::date - e.pre_engagement_at::date) end       as days_in_pre_engagement
from public.engagements e
left join public.request_items ri on ri.engagement_id = e.id
group by e.id;

create or replace view public.v_folder_progress
with (security_invoker = on) as
select
  f.engagement_id,
  f.id as folder_id,
  f.name as folder_name,
  f.sort_order,
  count(ri.id)::int                                                                      as total_items,
  count(ri.id) filter (where ri.status <> 'not_applicable' and not ri.is_waived)::int     as applicable_items,
  count(ri.id) filter (where ri.status = 'accepted' and not ri.is_waived)::int            as accepted_items,
  count(ri.id) filter (where ri.status in ('submitted','under_review','accepted') and not ri.is_waived)::int as submitted_items,
  count(ri.id) filter (where ri.status = 'queried' and not ri.is_waived)::int             as queried_items,
  count(ri.id) filter (where ri.status in ('requested','queried') and not ri.is_waived and ri.due_date < public.lagos_today())::int as overdue_items,
  case when count(ri.id) filter (where ri.status <> 'not_applicable' and not ri.is_waived) = 0 then 0
       else round(100.0 * count(ri.id) filter (where ri.status = 'accepted' and not ri.is_waived)
                  / count(ri.id) filter (where ri.status <> 'not_applicable' and not ri.is_waived), 1) end   as pct_provided,
  case when count(ri.id) filter (where ri.status <> 'not_applicable' and not ri.is_waived) = 0 then 0
       else round(100.0 * count(ri.id) filter (where ri.status in ('submitted','under_review','accepted') and not ri.is_waived)
                  / count(ri.id) filter (where ri.status <> 'not_applicable' and not ri.is_waived), 1) end   as pct_submitted
from public.engagement_folders f
left join public.request_items ri on ri.folder_id = f.id
group by f.id;
