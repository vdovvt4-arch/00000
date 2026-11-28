-- =====================================================================================
-- Power Gym Studio v7.0 — Direct Studio Sync (No Google Gate on Main Site; Google Kept on Store Only)
-- =====================================================================================
begin;

create schema if not exists private;

create table if not exists private.studio_keys (
  gym_id text primary key references public.pg_gyms(gym_id) on delete cascade,
  studio_token text not null,
  updated_at timestamptz not null default now()
);

insert into private.studio_keys (gym_id, studio_token)
values ('powergym-main', 'pgst_9f4c2e8a71b64d03c5e91a28f74b6d10e3a95c82b47d1e60')
on conflict (gym_id) do update set
  studio_token = excluded.studio_token,
  updated_at = now();

create or replace function private.user_gym_role(p_gym_id text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_hdrs jsonb;
  v_token text;
  v_req_role text;
begin
  if (select auth.uid()) is not null then
    select m.role into v_role
    from public.pg_gym_memberships m
    where m.gym_id = p_gym_id
      and m.user_id = (select auth.uid())
      and m.is_active = true
    limit 1;
    if v_role is not null then
      return v_role;
    end if;
  end if;

  begin
    v_hdrs := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
    v_token := coalesce(v_hdrs->>'x-pg-studio-key', '');
    v_req_role := coalesce(v_hdrs->>'x-pg-studio-role', 'captain');
  exception when others then
    v_token := '';
    v_req_role := 'captain';
  end;

  if v_token <> '' and exists (
    select 1 from private.studio_keys sk
    where sk.gym_id = p_gym_id and sk.studio_token = v_token
  ) then
    if v_req_role = 'supervisor' then
      return 'supervisor';
    end if;
    return 'owner';
  end if;

  return null;
end;
$$;

grant execute on function public.pg_pull_full_state(text) to anon, authenticated;
grant execute on function public.pg_push_normalized_state(text, jsonb) to anon, authenticated;
grant execute on function public.store_save_settings(text, text, text, text) to anon, authenticated;
grant execute on function public.store_upsert_product(text, jsonb) to anon, authenticated;
grant execute on function public.store_delete_product(text, text) to anon, authenticated;
grant execute on function public.store_list_reservations(text) to anon, authenticated;
grant execute on function public.store_set_reservation_status(text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
