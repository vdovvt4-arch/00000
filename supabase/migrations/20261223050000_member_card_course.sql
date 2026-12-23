-- =====================================================================================
-- Power Gym Studio v8.5 — Expose Course Notes & Images inside Member Card Portal RPC
-- =====================================================================================
begin;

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

grant execute on function public.pg_get_member_card(text, text, text, text) to anon, authenticated;
notify pgrst, 'reload schema';

commit;
