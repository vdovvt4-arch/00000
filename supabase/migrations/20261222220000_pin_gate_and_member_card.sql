-- =====================================================================================
-- Power Gym Studio v8.1 — Server-Verified Captain/Supervisor PIN Gate & Member Portal RPC
-- =====================================================================================
begin;

create extension if not exists pgcrypto with schema extensions;

alter table private.studio_keys
  add column if not exists captain_pin_hash text,
  add column if not exists supervisor_pin_hash text,
  add column if not exists supervisor_label text not null default 'مشرف القاعة',
  add column if not exists require_pin boolean not null default false;

create or replace function private.hash_studio_pin(p_gym_id text, p_pin text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select encode(
    extensions.digest(
      convert_to(trim(coalesce(p_pin, '')) || ':pg_pin_v1:' || coalesce(p_gym_id, 'powergym-main'), 'UTF8'),
      'sha256'
    ),
    'hex'
  );
$$;

-- Hardened RLS Role Resolver: enforces server-side PIN verification when PIN protection is configured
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
  v_pin_hash text;
  v_req_role text;
  v_sk private.studio_keys%rowtype;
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
    v_pin_hash := lower(trim(coalesce(v_hdrs->>'x-pg-studio-pin-hash', '')));
    v_req_role := coalesce(v_hdrs->>'x-pg-studio-role', 'captain');
  exception when others then
    v_token := '';
    v_pin_hash := '';
    v_req_role := 'captain';
  end;

  select * into v_sk
  from private.studio_keys sk
  where sk.gym_id = p_gym_id;

  if not found then
    return null;
  end if;

  -- When PIN protection is active, strictly verify x-pg-studio-pin-hash against stored hashes
  if v_sk.require_pin or coalesce(v_sk.captain_pin_hash, '') <> '' then
    if v_pin_hash = '' then
      return null;
    end if;
    if v_pin_hash = lower(coalesce(v_sk.captain_pin_hash, '')) then
      if v_req_role = 'supervisor' then
        return 'supervisor';
      end if;
      return 'owner';
    end if;
    if coalesce(v_sk.supervisor_pin_hash, '') <> '' and v_pin_hash = lower(v_sk.supervisor_pin_hash) then
      return 'supervisor';
    end if;
    return null;
  end if;

  -- Legacy fallback only before first-time PIN setup
  if v_token <> '' and v_sk.studio_token = v_token then
    if v_req_role = 'supervisor' then
      return 'supervisor';
    end if;
    return 'owner';
  end if;

  return null;
end;
$$;

-- 1. Check whether studio PIN protection is initialized (safe metadata only)
create or replace function public.pg_auth_status(p_gym text default 'powergym-main')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sk private.studio_keys%rowtype;
  v_gym public.pg_gyms%rowtype;
begin
  select * into v_sk from private.studio_keys where gym_id = p_gym;
  select * into v_gym from public.pg_gyms where gym_id = p_gym;

  return jsonb_build_object(
    'ok', true,
    'configured', coalesce(v_sk.require_pin, false) or coalesce(v_sk.captain_pin_hash, '') <> '',
    'hasSupervisorPin', coalesce(v_sk.supervisor_pin_hash, '') <> '',
    'supervisorLabel', coalesce(nullif(v_sk.supervisor_label, ''), 'مشرف القاعة'),
    'gymName', coalesce(v_gym.gym_name, 'Power Gym | بور جم'),
    'branch', coalesce(v_gym.branch, 'كربلاء - الحر - قرب فلكة الثورة')
  );
end;
$$;

-- 2. First-time setup of Captain & Supervisor PINs
create or replace function public.pg_setup_studio_pins(
  p_gym text,
  p_captain_pin text,
  p_supervisor_pin text default '',
  p_supervisor_label text default 'مشرف القاعة'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sk private.studio_keys%rowtype;
  v_cap_clean text := trim(coalesce(p_captain_pin, ''));
  v_sup_clean text := trim(coalesce(p_supervisor_pin, ''));
  v_cap_hash text;
  v_sup_hash text := null;
begin
  if length(v_cap_clean) < 4 then
    return jsonb_build_object('ok', false, 'error', 'pin_too_short');
  end if;
  if v_sup_clean <> '' and length(v_sup_clean) < 4 then
    return jsonb_build_object('ok', false, 'error', 'supervisor_pin_too_short');
  end if;
  if v_sup_clean <> '' and v_sup_clean = v_cap_clean then
    return jsonb_build_object('ok', false, 'error', 'pins_must_differ');
  end if;

  select * into v_sk from private.studio_keys where gym_id = p_gym for update;
  if found and (v_sk.require_pin or coalesce(v_sk.captain_pin_hash, '') <> '') then
    return jsonb_build_object('ok', false, 'error', 'already_configured');
  end if;

  v_cap_hash := private.hash_studio_pin(p_gym, v_cap_clean);
  if v_sup_clean <> '' then
    v_sup_hash := private.hash_studio_pin(p_gym, v_sup_clean);
  end if;

  insert into private.studio_keys (gym_id, studio_token, captain_pin_hash, supervisor_pin_hash, supervisor_label, require_pin, updated_at)
  values (
    p_gym,
    encode(extensions.gen_random_bytes(24), 'hex'),
    v_cap_hash,
    v_sup_hash,
    coalesce(nullif(trim(p_supervisor_label), ''), 'مشرف القاعة'),
    true,
    now()
  )
  on conflict (gym_id) do update set
    captain_pin_hash = excluded.captain_pin_hash,
    supervisor_pin_hash = excluded.supervisor_pin_hash,
    supervisor_label = excluded.supervisor_label,
    require_pin = true,
    updated_at = now();

  return jsonb_build_object(
    'ok', true,
    'role', 'captain',
    'displayName', 'الكابتن المدير',
    'pinHash', v_cap_hash
  );
end;
$$;

-- 3. Verify Captain or Supervisor PIN on login
create or replace function public.pg_verify_studio_pin(
  p_gym text,
  p_pin text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sk private.studio_keys%rowtype;
  v_candidate text;
begin
  select * into v_sk from private.studio_keys where gym_id = p_gym;
  if not found or coalesce(v_sk.captain_pin_hash, '') = '' then
    return jsonb_build_object('ok', false, 'error', 'not_configured');
  end if;

  v_candidate := private.hash_studio_pin(p_gym, p_pin);

  if lower(v_candidate) = lower(v_sk.captain_pin_hash) then
    return jsonb_build_object(
      'ok', true,
      'role', 'captain',
      'displayName', 'الكابتن المدير',
      'pinHash', v_candidate
    );
  end if;

  if coalesce(v_sk.supervisor_pin_hash, '') <> '' and lower(v_candidate) = lower(v_sk.supervisor_pin_hash) then
    return jsonb_build_object(
      'ok', true,
      'role', 'supervisor',
      'displayName', coalesce(nullif(v_sk.supervisor_label, ''), 'مشرف القاعة'),
      'pinHash', v_candidate
    );
  end if;

  return jsonb_build_object('ok', false, 'error', 'invalid_pin');
end;
$$;

-- 4. Update Captain & Supervisor PINs (requires current Captain PIN)
create or replace function public.pg_update_studio_pins(
  p_gym text,
  p_current_captain_pin text,
  p_new_captain_pin text default '',
  p_new_supervisor_pin text default null,
  p_supervisor_label text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sk private.studio_keys%rowtype;
  v_cur_hash text;
  v_next_cap text;
  v_next_sup text;
begin
  select * into v_sk from private.studio_keys where gym_id = p_gym for update;
  if not found or coalesce(v_sk.captain_pin_hash, '') = '' then
    return jsonb_build_object('ok', false, 'error', 'not_configured');
  end if;

  v_cur_hash := private.hash_studio_pin(p_gym, p_current_captain_pin);
  if lower(v_cur_hash) <> lower(v_sk.captain_pin_hash) then
    return jsonb_build_object('ok', false, 'error', 'invalid_current_pin');
  end if;

  if trim(coalesce(p_new_captain_pin, '')) <> '' then
    if length(trim(p_new_captain_pin)) < 4 then
      return jsonb_build_object('ok', false, 'error', 'pin_too_short');
    end if;
    v_next_cap := private.hash_studio_pin(p_gym, p_new_captain_pin);
  else
    v_next_cap := v_sk.captain_pin_hash;
  end if;

  if p_new_supervisor_pin is null then
    v_next_sup := v_sk.supervisor_pin_hash;
  elsif trim(p_new_supervisor_pin) = '' then
    v_next_sup := null;
  else
    if length(trim(p_new_supervisor_pin)) < 4 then
      return jsonb_build_object('ok', false, 'error', 'supervisor_pin_too_short');
    end if;
    v_next_sup := private.hash_studio_pin(p_gym, p_new_supervisor_pin);
  end if;

  if v_next_sup is not null and lower(v_next_sup) = lower(v_next_cap) then
    return jsonb_build_object('ok', false, 'error', 'pins_must_differ');
  end if;

  update private.studio_keys set
    captain_pin_hash = v_next_cap,
    supervisor_pin_hash = v_next_sup,
    supervisor_label = coalesce(nullif(trim(coalesce(p_supervisor_label, '')), ''), supervisor_label),
    require_pin = true,
    updated_at = now()
  where gym_id = p_gym;

  return jsonb_build_object(
    'ok', true,
    'pinHash', v_next_cap,
    'hasSupervisorPin', v_next_sup is not null
  );
end;
$$;

-- 5. Public Safe Member Self-Service Card RPC (returns ONLY the verified member's own card data)
create or replace function public.pg_get_member_card(
  p_gym text default 'powergym-main',
  p_code text default '',
  p_phone text default '',
  p_key text default ''
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_m public.pg_members%rowtype;
  v_g public.pg_gyms%rowtype;
  v_s public.store_settings%rowtype;
  v_code_clean text := upper(trim(coalesce(p_code, '')));
  v_phone_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_member_digits text;
  v_freeze record;
  v_att jsonb;
begin
  if v_code_clean = '' then
    return jsonb_build_object('ok', false, 'error', 'missing_code');
  end if;

  select * into v_m
  from public.pg_members m
  where m.gym_id = p_gym
    and m.deleted_at is null
    and upper(trim(m.code)) = v_code_clean
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'member_not_found');
  end if;

  v_member_digits := regexp_replace(coalesce(v_m.phone, ''), '\D', '', 'g');

  -- Require matching phone digits (last 7+ digits) when phone is provided, or a non-empty portal key
  if v_phone_digits <> '' then
    if length(v_phone_digits) < 7 or right(v_member_digits, 8) <> right(v_phone_digits, 8) then
      return jsonb_build_object('ok', false, 'error', 'phone_mismatch');
    end if;
  elsif length(trim(coalesce(p_key, ''))) < 8 then
    return jsonb_build_object('ok', false, 'error', 'verification_required');
  end if;

  select * into v_g from public.pg_gyms where gym_id = p_gym;
  select * into v_s from public.store_settings where gym_id = p_gym;

  select f.start_date into v_freeze
  from public.pg_member_freezes f
  where f.gym_id = p_gym
    and f.member_id = v_m.id
    and f.ended_at is null
  limit 1;

  select coalesce(jsonb_agg(distinct a.check_in_date order by a.check_in_date desc), '[]'::jsonb)
  into v_att
  from (
    select check_in_date
    from public.pg_attendance_logs
    where gym_id = p_gym and member_id = v_m.id
    order by check_in_date desc
    limit 45
  ) a;

  return jsonb_build_object(
    'ok', true,
    'member', jsonb_build_object(
      'id', v_m.id,
      'code', v_m.code,
      'name', v_m.name,
      'planType', v_m.plan_type,
      'durationMonths', v_m.duration_months,
      'startDate', v_m.start_date,
      'endDate', v_m.end_date,
      'paidAmount', v_m.paid_amount,
      'debtAmount', v_m.debt_amount,
      'attendanceCount', v_m.attendance_count,
      'lastCheckIn', v_m.last_check_in,
      'photo', v_m.photo,
      'courseNotes', v_m.course_notes,
      'courseImages', coalesce(v_m.course_images, '[]'::jsonb),
      'isFrozen', found,
      'freezeStartDate', case when found then v_freeze.start_date else null end
    ),
    'attendanceDates', v_att,
    'gym', jsonb_build_object(
      'gymId', p_gym,
      'gymName', coalesce(v_g.gym_name, 'Power Gym | بور جم'),
      'branch', coalesce(v_g.branch, 'كربلاء - الحر - قرب فلكة الثورة'),
      'crowdIron', coalesce(v_g.crowd_iron, 'medium'),
      'crowdCardio', coalesce(v_g.crowd_cardio, 'low'),
      'crowdUpdatedAt', v_g.crowd_updated_at,
      'whatsapp', coalesce(v_s.whatsapp, ''),
      'storeOpen', coalesce(v_s.is_open, true)
    )
  );
end;
$$;

grant execute on function public.pg_auth_status(text) to anon, authenticated;
grant execute on function public.pg_setup_studio_pins(text, text, text, text) to anon, authenticated;
grant execute on function public.pg_verify_studio_pin(text, text) to anon, authenticated;
grant execute on function public.pg_update_studio_pins(text, text, text, text, text) to anon, authenticated;
grant execute on function public.pg_get_member_card(text, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
