/* =============================================================================
   0017  Bridge tools

     1. Waived items leave the client reminder e-mails
     2. Annotations: a layer on top of a document. The file never changes and
        clients never see the layer.
     3. Checklist library by unit and industry
     4. Prior-year rollover: link files a client already gave us into the new
        engagement, without copying them or asking again
   ============================================================================= */
set client_min_messages = warning;

do $$
declare v_src text; v_find text := 'ri.engagement_id = r.id and ri.status in (''requested'', ''queried'')';
begin
  v_src := pg_get_functiondef('public.reminder_digests_due(timestamptz)'::regprocedure);
  if position(v_find in v_src) = 0 then raise exception 'reminder_digests_due has changed; update migration 0017'; end if;
  execute replace(v_src, v_find, v_find || ' and not ri.is_waived');
end $$;

/* ---------------------------------------------------------------------------
   2. Annotations
   --------------------------------------------------------------------------- */
create table public.document_annotations (
  id             uuid primary key default gen_random_uuid(),
  engagement_id  uuid not null references public.engagements (id) on delete cascade,
  file_id        uuid references public.request_item_files (id) on delete cascade,
  document_id    uuid references public.engagement_documents (id) on delete cascade,
  page           int not null default 1 check (page between 1 and 5000),
  kind           text not null check (kind in ('highlight', 'pen', 'note', 'tag')),
  shape          jsonb not null check (jsonb_typeof(shape) = 'object' and pg_column_size(shape) < 65536),
  body           text check (length(body) <= 2000),
  color          text not null default 'amber' check (color in ('amber', 'blue', 'green', 'red')),
  created_by     uuid not null references public.profiles (id),
  created_at     timestamptz not null default now(),
  removed_at     timestamptz,
  removed_by     uuid references public.profiles (id),
  check (num_nonnulls(file_id, document_id) = 1),
  check (kind not in ('note', 'tag') or length(trim(coalesce(body, ''))) > 0)
);
create index document_annotations_file_idx on public.document_annotations (file_id) where file_id is not null;
create index document_annotations_doc_idx on public.document_annotations (document_id) where document_id is not null;

create or replace function public.tg_annotation_fill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.file_id is not null then
    select engagement_id into new.engagement_id from public.request_item_files where id = new.file_id;
  else
    select engagement_id into new.engagement_id from public.engagement_documents where id = new.document_id;
  end if;
  if new.engagement_id is null then raise exception 'Document not found'; end if;
  new.created_by := coalesce(auth.uid(), new.created_by);
  new.removed_at := null; new.removed_by := null;
  return new;
end $$;
create trigger document_annotations_fill before insert on public.document_annotations for each row execute function public.tg_annotation_fill();
create trigger document_annotations_locked before update or delete on public.document_annotations for each row execute function public.tg_engagement_locked();
/* named to run after _fill, once engagement_id is known */
create trigger document_annotations_locked_ins before insert on public.document_annotations for each row execute function public.tg_engagement_locked();

/* Firm side only, and only on documents the reader can open. */
create or replace function public.can_annotate(p_file uuid, p_document uuid, p_write boolean)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when p_write then public.is_engagement_team(x.engagement_id) or public.is_engagement_eqcr(x.engagement_id)
                else public.is_engagement_member(x.engagement_id) end
           and (x.item is null or public.can_view_request_item(x.item))
    from (select engagement_id, request_item_id as item from public.request_item_files where id = p_file
          union all select engagement_id, null from public.engagement_documents where id = p_document) x), false)
$$;

/* Show the original, or put the marks back. Leads can clear everyone's marks;
   others clear their own. Nothing is destroyed, so restore always works. */
create or replace function public.set_annotations_removed(p_ids uuid[], p_removed boolean)
returns int language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  update public.document_annotations a set removed_at = case when p_removed then now() end, removed_by = case when p_removed then auth.uid() end
  where a.id = any(p_ids) and (a.removed_at is null) = p_removed
    and public.can_annotate(a.file_id, a.document_id, true)
    and (a.created_by = auth.uid() or public.can_manage_engagement(a.engagement_id));
  get diagnostics v_n = row_count;
  return v_n;
end $$;

/* ---------------------------------------------------------------------------
   3. Checklist library
   --------------------------------------------------------------------------- */
create table public.checklist_templates (
  id           uuid primary key default gen_random_uuid(),
  unit_id      uuid not null references public.units (id),
  industry_id  uuid references public.industries (id) on delete set null,
  name         text not null check (length(trim(name)) between 2 and 120),
  is_active    boolean not null default true,
  created_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
comment on column public.checklist_templates.industry_id is 'Null: suits every industry in the unit';
create unique index checklist_templates_name_uq on public.checklist_templates (unit_id, lower(name));

create table public.checklist_template_items (
  id           uuid primary key default gen_random_uuid(),
  template_id  uuid not null references public.checklist_templates (id) on delete cascade,
  code         text not null check (code ~ '^[A-Z0-9][A-Z0-9_.-]{1,30}$'),
  title        text not null check (length(trim(title)) between 2 and 300),
  description  text,
  folder       text not null check (length(trim(folder)) between 1 and 100),
  is_critical  boolean not null default false,
  priority     public.item_priority not null default 'normal',
  file_class   public.file_class not null default 'current',
  sort_order   int not null default 0,
  unique (template_id, code)
);
create index checklist_template_items_idx on public.checklist_template_items (template_id, sort_order);

create or replace function public.can_edit_checklist_template(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_app_permission('manage_checklist')
     and coalesce((select public.in_unit(unit_id) from public.checklist_templates where id = p_id), false)
$$;

/* Start a template from the master checklist of an engagement type. */
create or replace function public.copy_master_to_template(p_template_id uuid, p_engagement_type_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not public.can_edit_checklist_template(p_template_id) then raise exception 'Not permitted' using errcode = '42501'; end if;
  insert into public.checklist_template_items (template_id, code, title, description, folder, is_critical, priority, file_class, sort_order)
  select p_template_id, m.code, m.title, m.guidance, m.default_folder, m.is_critical, m.default_priority, coalesce(m.file_class, 'current'), c.sort_order * 1000 + m.sort_order
  from public.master_checklist_items m join public.master_categories c on c.id = m.category_id
  join public.master_item_engagement_types t on t.master_item_id = m.id and t.engagement_type_id = p_engagement_type_id
  where m.is_active
  on conflict (template_id, code) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create or replace function public.apply_template_items(p_engagement_id uuid, p_item_ids uuid[], p_due_date date)
returns int language plpgsql security definer set search_path = public as $$
declare v_eng record; r record; v_folder uuid; v_n int := 0;
begin
  select * into v_eng from public.engagements where id = p_engagement_id;
  for r in
    select i.* from public.checklist_template_items i join public.checklist_templates t on t.id = i.template_id and t.unit_id = v_eng.unit_id
    where i.id = any(coalesce(p_item_ids, '{}'))
      and not exists (select 1 from public.request_items x where x.engagement_id = p_engagement_id and x.code = i.code)
    order by i.sort_order, i.code
  loop
    select id into v_folder from public.engagement_folders where engagement_id = p_engagement_id and parent_id is null and lower(name) = lower(r.folder);
    if v_folder is null then
      insert into public.engagement_folders (engagement_id, name, sort_order, storage_path)
      values (p_engagement_id, r.folder, coalesce((select max(sort_order) + 10 from public.engagement_folders where engagement_id = p_engagement_id), 10),
              v_eng.storage_root || '/' || public.path_segment(r.folder)) returning id into v_folder;
    end if;
    insert into public.request_items (engagement_id, folder_id, code, title, guidance, is_critical, priority, file_class, due_date, sort_order, issued_at)
    values (p_engagement_id, v_folder, r.code, r.title, r.description, r.is_critical, r.priority, r.file_class, p_due_date, r.sort_order,
            case when v_eng.status not in ('draft', 'awaiting_approval') then now() end);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function public.add_template_items(p_engagement_id uuid, p_item_ids uuid[], p_due_date date default null)
returns int language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit_request_list(p_engagement_id) then raise exception 'Not permitted' using errcode = '42501'; end if;
  return public.apply_template_items(p_engagement_id, p_item_ids, p_due_date);
end $$;

/* Create with items from the library, in one transaction. */
create or replace function public.create_engagement_from_checklist(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  v_id := public.create_dashboard_engagement(p);
  perform public.apply_template_items(v_id, array(select jsonb_array_elements_text(coalesce(p -> 'template_item_ids', '[]'::jsonb))::uuid),
                                      nullif(p ->> 'default_due_date', '')::date);
  return v_id;
end $$;

/* ---------------------------------------------------------------------------
   4. Prior-year rollover
   --------------------------------------------------------------------------- */
create table public.request_item_carried_files (
  request_item_id       uuid not null references public.request_items (id) on delete cascade,
  file_id               uuid not null references public.request_item_files (id) on delete cascade,
  engagement_id         uuid not null references public.engagements (id) on delete cascade,
  source_engagement_id  uuid not null references public.engagements (id) on delete cascade,
  source_year           int not null,
  carried_by            uuid references public.profiles (id) on delete set null,
  carried_at            timestamptz not null default now(),
  primary key (request_item_id, file_id)
);
create index carried_files_file_idx on public.request_item_carried_files (file_id);
create index carried_files_engagement_idx on public.request_item_carried_files (engagement_id);

/* What this client already gave us in earlier years. Confidential (locked)
   requests are never offered. */
create or replace function public.prior_year_items(p_engagement_id uuid)
returns table (item_id uuid, engagement_id uuid, engagement_code text, fy int, code text, title text, folder text, file_class text, files int, already_carried boolean)
language sql stable security definer set search_path = public as $$
  select i.id, s.id, s.code, extract(year from s.period_end)::int, i.code, i.title, f.name, coalesce(i.file_class::text, 'current'), n.files,
         exists (select 1 from public.request_item_carried_files c join public.request_item_files x on x.id = c.file_id
                 where c.engagement_id = p_engagement_id and x.request_item_id = i.id)
  from public.engagements e
  join public.engagements s on s.client_id = e.client_id and s.unit_id = e.unit_id and s.id <> e.id and s.deleted_at is null and s.period_end < e.period_end
  join public.request_items i on i.engagement_id = s.id and i.status = 'accepted' and not i.is_locked
  join public.engagement_folders f on f.id = i.folder_id
  cross join lateral (select count(*)::int as files from public.request_item_files x
    where x.request_item_id = i.id and x.kind = 'client_submission' and x.upload_state = 'stored' and x.submitted_at is not null and x.version_no = i.current_version) n
  where e.id = p_engagement_id and n.files > 0 and public.can_edit_request_list(p_engagement_id)
  order by s.period_end desc, f.sort_order, i.sort_order, i.code
$$;

create or replace function public.carry_forward_items(p_engagement_id uuid, p_item_ids uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare v_eng record; r record; v_item uuid; v_folder uuid; v_n int := 0;
begin
  select * into v_eng from public.engagements where id = p_engagement_id for update;
  if v_eng.id is null or not public.can_edit_request_list(p_engagement_id) then raise exception 'Not permitted' using errcode = '42501'; end if;
  if v_eng.status not in ('draft', 'awaiting_approval') then
    raise exception 'Prior-year files can be rolled forward only before the list goes to the client';
  end if;
  if v_eng.locked_at is not null then raise exception 'This engagement is locked'; end if;
  for r in
    select p.*, i.guidance, i.is_critical, i.priority, i.file_class as fclass, i.sort_order, i.current_version, i.master_item_id, i.master_revision, i.category_id
    from public.prior_year_items(p_engagement_id) p join public.request_items i on i.id = p.item_id where p.item_id = any(p_item_ids)
  loop
    select id into v_item from public.request_items where request_items.engagement_id = p_engagement_id and request_items.code = r.code;
    if v_item is null then
      select id into v_folder from public.engagement_folders f where f.engagement_id = p_engagement_id and f.parent_id is null and lower(f.name) = lower(r.folder);
      if v_folder is null then
        insert into public.engagement_folders (engagement_id, name, sort_order, storage_path)
        values (p_engagement_id, r.folder, coalesce((select max(f.sort_order) + 10 from public.engagement_folders f where f.engagement_id = p_engagement_id), 10),
                v_eng.storage_root || '/' || public.path_segment(r.folder)) returning id into v_folder;
      end if;
      insert into public.request_items (engagement_id, folder_id, category_id, master_item_id, master_revision, code, title, guidance, is_critical, priority, file_class, sort_order)
      values (p_engagement_id, v_folder, r.category_id, r.master_item_id, r.master_revision, r.code, r.title, r.guidance, r.is_critical, r.priority, r.fclass, r.sort_order)
      returning id into v_item;
    end if;
    insert into public.request_item_carried_files (request_item_id, file_id, engagement_id, source_engagement_id, source_year, carried_by)
    select v_item, x.id, p_engagement_id, r.engagement_id, r.fy, auth.uid() from public.request_item_files x
    where x.request_item_id = r.item_id and x.kind = 'client_submission' and x.upload_state = 'stored' and x.submitted_at is not null and x.version_no = r.current_version
    on conflict do nothing;
    perform set_config('app.workflow', 'on', true);
    perform set_config('app.status_note', 'Rolled forward from FY' || r.fy || ' (' || r.engagement_code || ')', true);
    update public.request_items set status = 'accepted', accepted_at = now(), accepted_by = auth.uid() where id = v_item and status = 'requested';
    perform set_config('app.workflow', '', true);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

/* Take the files off again and go back to asking for the item. */
create or replace function public.undo_carry_forward(p_item_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_item record;
begin
  select i.*, e.status as eng_status into v_item from public.request_items i join public.engagements e on e.id = i.engagement_id where i.id = p_item_id;
  if v_item.id is null or not public.can_edit_request_list(v_item.engagement_id) then raise exception 'Not permitted' using errcode = '42501'; end if;
  if not exists (select 1 from public.request_item_carried_files where request_item_id = p_item_id) then return; end if;
  if v_item.eng_status not in ('draft', 'awaiting_approval') then raise exception 'The list is already with the client. Reopen the request to ask for a new copy.'; end if;
  delete from public.request_item_carried_files where request_item_id = p_item_id;
  perform set_config('app.workflow', 'on', true);
  perform set_config('app.status_note', 'Rolled forward files removed', true);
  update public.request_items set status = 'requested', accepted_at = null, accepted_by = null where id = p_item_id and status = 'accepted' and current_version = 0;
  perform set_config('app.workflow', '', true);
end $$;

/* Moving an engagement to another client breaks the link in both directions:
   its own rolled forward files belong to the old client, and files it gave to a
   later year now belong to someone else. A locked engagement loses the file but
   keeps its recorded statuses. */
create or replace function public.tg_drop_carried_on_client_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_prev text := coalesce(current_setting('app.workflow', true), ''); v_note text := coalesce(current_setting('app.status_note', true), ''); v_items uuid[];
begin
  if new.client_id is distinct from old.client_id then
    with gone as (delete from public.request_item_carried_files where engagement_id = new.id or source_engagement_id = new.id returning request_item_id)
    select array_agg(distinct request_item_id) into v_items from gone;
    perform set_config('app.workflow', 'on', true);
    perform set_config('app.status_note', 'Rolled forward files removed: an engagement moved to another client', true);
    update public.request_items i set status = 'requested', accepted_at = null, accepted_by = null
    where i.id = any(v_items) and i.status = 'accepted' and i.current_version = 0
      and not exists (select 1 from public.request_item_carried_files c where c.request_item_id = i.id)
      and exists (select 1 from public.engagements e where e.id = i.engagement_id and e.locked_at is null);
    perform set_config('app.workflow', v_prev, true);
    perform set_config('app.status_note', v_note, true);
  end if;
  return null;
end $$;
create trigger engagements_drop_carried after update of client_id on public.engagements for each row execute function public.tg_drop_carried_on_client_change();

/* A carried file opens for whoever can see the request it was carried to. */
create or replace function public.can_view_carried_file(p_file uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.request_item_carried_files c where c.file_id = p_file and public.can_view_request_item(c.request_item_id))
$$;
create policy files_select_carried on public.request_item_files for select to authenticated using (public.can_view_carried_file(id));

/* ---------------------------------------------------------------------------
   Security and audit
   --------------------------------------------------------------------------- */
do $$
declare t text;
begin
  foreach t in array array['document_annotations', 'checklist_templates', 'checklist_template_items', 'request_item_carried_files'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant insert on public.document_annotations to authenticated;
grant insert, update on public.checklist_templates to authenticated;
grant insert, update, delete on public.checklist_template_items to authenticated;

create policy annotations_select on public.document_annotations for select to authenticated using (public.can_annotate(file_id, document_id, false));
create policy annotations_insert on public.document_annotations for insert to authenticated with check (public.can_annotate(file_id, document_id, true));
create policy ctemplates_select on public.checklist_templates for select to authenticated using (public.in_unit(unit_id));
create policy ctemplates_ins on public.checklist_templates for insert to authenticated with check (public.has_app_permission('manage_checklist') and public.in_unit(unit_id));
create policy ctemplates_upd on public.checklist_templates for update to authenticated
  using (public.has_app_permission('manage_checklist') and public.in_unit(unit_id)) with check (public.has_app_permission('manage_checklist') and public.in_unit(unit_id));
create policy ctitems_select on public.checklist_template_items for select to authenticated
  using (exists (select 1 from public.checklist_templates t where t.id = template_id and public.in_unit(t.unit_id)));
create policy ctitems_ins on public.checklist_template_items for insert to authenticated with check (public.can_edit_checklist_template(template_id));
create policy ctitems_upd on public.checklist_template_items for update to authenticated using (public.can_edit_checklist_template(template_id)) with check (public.can_edit_checklist_template(template_id));
create policy ctitems_del on public.checklist_template_items for delete to authenticated using (public.can_edit_checklist_template(template_id));
create policy carried_select on public.request_item_carried_files for select to authenticated using (public.can_view_request_item(request_item_id));

create trigger audit_document_annotations after insert or update or delete on public.document_annotations for each row execute function public.tg_audit_row('annotation');
create trigger audit_checklist_templates after insert or update or delete on public.checklist_templates for each row execute function public.tg_audit_row('checklist_template');
create trigger audit_carried_files after insert or delete on public.request_item_carried_files for each row execute function public.tg_audit_row('carried_file');

revoke execute on function
  public.tg_annotation_fill(), public.can_annotate(uuid, uuid, boolean), public.set_annotations_removed(uuid[], boolean), public.can_edit_checklist_template(uuid),
  public.copy_master_to_template(uuid, uuid), public.apply_template_items(uuid, uuid[], date), public.add_template_items(uuid, uuid[], date),
  public.create_engagement_from_checklist(jsonb), public.prior_year_items(uuid), public.carry_forward_items(uuid, uuid[]), public.undo_carry_forward(uuid),
  public.tg_drop_carried_on_client_change(), public.can_view_carried_file(uuid)
from public, anon, authenticated;
grant execute on function
  public.can_annotate(uuid, uuid, boolean), public.set_annotations_removed(uuid[], boolean), public.can_edit_checklist_template(uuid),
  public.copy_master_to_template(uuid, uuid), public.add_template_items(uuid, uuid[], date), public.create_engagement_from_checklist(jsonb),
  public.prior_year_items(uuid), public.carry_forward_items(uuid, uuid[]), public.undo_carry_forward(uuid), public.can_view_carried_file(uuid)
to authenticated;
