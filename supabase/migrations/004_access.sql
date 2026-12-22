-- Permissions, proof photo storage and realtime.

-- Postgres and Supabase let everyone execute new functions by default: take that away, then allow exactly the API.
revoke execute on all functions in schema public, private from public, anon, authenticated;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = any (array[
             'save_profile','open_app','create_group','join_group','leave_group','rotate_invite','set_role',
             'remove_member','readmit_member','update_group','add_pool_item','delete_pool_item','create_task',
             'rename_task','archive_task','log_task','undo_log','set_away','end_away','propose_penalty',
             'vote_penalty','veto_penalty','submit_penalty','review_penalty','void_penalty','get_today',
             'get_group','get_penalties','get_feed','react','get_stats','get_member'])
  loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

grant execute on function private.is_member(uuid), private.can_upload(text), private.can_read_proof(text),
  private.can_delete_proof(text, timestamptz) to authenticated;

-- Live updates: members may read their group's events (and nothing else).
grant select on public.events to authenticated;
drop policy if exists events_read on public.events;
create policy events_read on public.events for select to authenticated using (private.is_member(group_id));
alter publication supabase_realtime add table public.events;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proofs', 'proofs', false, 1048576, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg'];

drop policy if exists proofs_insert on storage.objects;
create policy proofs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'proofs' and private.can_upload(name));
drop policy if exists proofs_read on storage.objects;
create policy proofs_read on storage.objects for select to authenticated
  using (bucket_id = 'proofs' and private.can_read_proof(name));
drop policy if exists proofs_delete on storage.objects;
create policy proofs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'proofs' and private.can_delete_proof(name, created_at));
