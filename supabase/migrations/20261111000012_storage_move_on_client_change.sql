-- =============================================================================
-- 0012: Physically relocate an engagement's files when its client changes.
--
-- Before: change_engagement_client() only flipped client_id + storage_root and
-- wrote an audit row; the logical folder strings and the real objects stranded
-- under the OLD client's root.
--
-- Now: the function also rewrites the LOGICAL engagement_folders paths in-place
-- (so NEW uploads land in the new client's folder immediately) and raises a
-- storage_move_pending flag when already-uploaded objects still sit under the
-- old root. The app (migrateEngagementStorage server action) then moves the
-- bytes in resumable, idempotent batches and clears the flag.
--
-- NOTE: a completed upload is upload_state = 'stored' (the upload_state enum is
-- 'pending' | 'stored' | 'failed'); there is no 'uploaded' state. Soft-deleted
-- engagement_documents (deleted_at is not null) are left where they are.
--
-- Idempotent, single transaction, no min()/max() over uuid.
-- =============================================================================

alter table public.engagements
  add column if not exists storage_move_pending boolean not null default false;

create or replace function public.change_engagement_client(p_engagement_id uuid, p_new_client_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_eng record; v_old_client uuid; v_name text; v_old_root text; v_new_root text;
begin
  if not public.is_engagement_team(p_engagement_id) then
    raise exception 'Only the engagement team can change the client' using errcode = '42501';
  end if;
  select * into v_eng from public.engagements where id = p_engagement_id for update;
  if v_eng.id is null then raise exception 'Engagement not found'; end if;
  select name into v_name from public.clients where id = p_new_client_id and is_active;
  if v_name is null then raise exception 'Unknown or inactive client'; end if;
  v_old_client := v_eng.client_id;
  if v_old_client = p_new_client_id then return; end if;

  v_old_root := v_eng.storage_root;
  v_new_root := 'PBC/' || public.path_segment(v_name) || '/' || public.path_segment(v_eng.code);

  update public.engagements set client_id = p_new_client_id, storage_root = v_new_root, updated_at = now()
  where id = p_engagement_id;

  -- (a) Rewrite the LOGICAL folder strings right away (no real objects here, so
  --     this is a pure string update). New uploads immediately use the new root.
  update public.engagement_folders
  set storage_path = v_new_root || substr(storage_path, length(v_old_root) + 1)
  where engagement_id = p_engagement_id
    and storage_path like v_old_root || '%';

  -- (b) Flag a physical move only when already-uploaded objects still sit under
  --     the old root; the app relocates them and clears the flag. Left false
  --     when there is nothing to move.
  update public.engagements e set storage_move_pending =
       exists (select 1 from public.request_item_files f
               where f.engagement_id = p_engagement_id and f.upload_state = 'stored'
                 and f.storage_path not like v_new_root || '/%')
    or exists (select 1 from public.engagement_documents d
               where d.engagement_id = p_engagement_id and d.upload_state = 'stored'
                 and d.deleted_at is null
                 and d.storage_path not like v_new_root || '/%')
  where e.id = p_engagement_id;

  insert into public.audit_log (actor_id, actor_role, action, entity_type, entity_id, engagement_id, before, after)
  values (auth.uid(), public.current_app_role()::text, 'engagement_client_changed', 'engagement', p_engagement_id::text, p_engagement_id,
          jsonb_build_object('client_id', v_old_client, 'storage_root', v_old_root),
          jsonb_build_object('client_id', p_new_client_id, 'storage_root', v_new_root));
end $$;

-- change_engagement_client keeps the execute grant it had under 0010; re-grant
-- so this migration is self-contained and safe to run on its own.
grant execute on function public.change_engagement_client(uuid, uuid) to authenticated;
