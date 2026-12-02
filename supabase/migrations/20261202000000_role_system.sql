-- =============================================================================
-- 역할 다섯 단계
--
--   student  일반 학생      열람, 내 정보
--   scout    학생 기록관    능력치 수정 제안(근거 영상 필수), 영상 등록, MVP 제안
--   coach    반별 감독      자기 팀 선발 명단·포메이션·등번호 제출
--   admin    관리자         제안 승인, 경기 확정, 계정 발급
--   owner    최종관리자     관리자 임명, 되돌릴 수 없는 작업
--
-- 역할을 한 줄로 세우지 않는다. 기록관과 감독은 서로 다른 일을 하지 상하가
-- 아니다. 관리자·최종관리자만 위에 얹힌다. 그래서 판정을 역할 이름이 아니라
-- 할 수 있는 일로 나눈다.
--
-- 기존 'staff' 는 'admin' 으로 옮긴다. is_staff() 는 하위 호환으로 남긴다.
-- 여러 번 실행해도 같은 결과가 되도록 작성한다.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. role 값 넓히기
-- -----------------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;

update public.profiles set role = 'admin' where role = 'staff';

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('student', 'scout', 'coach', 'admin', 'owner'));

-- -----------------------------------------------------------------------------
-- 2. 팀별 감독
--
-- 한 팀에 감독이 여럿일 수 있고(담임 + 학생 감독), 한 사람이 여러 팀을 맡을
-- 수도 있다. profiles 가 아니라 auth.users 를 가리키면 프로필이 없는 계정이
-- 감독이 되는 것을 막지 못하므로 profiles 를 가리킨다.
-- -----------------------------------------------------------------------------
create table if not exists public.team_coaches (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  assigned_by uuid references auth.users(id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create index if not exists team_coaches_user_idx on public.team_coaches (user_id);

-- -----------------------------------------------------------------------------
-- 3. 판정 함수
--
-- RLS 안에서 쓰이므로 security definer 로 둔다. 그러지 않으면 profiles 를
-- 읽는 순간 profiles 의 RLS 가 다시 걸려 재귀한다.
-- -----------------------------------------------------------------------------

-- 최종관리자. admins 표는 SQL 로 직접 심는 부트스트랩 경로이므로 여기 있는
-- 사람은 최종관리자로 본다. set_profile_role 이 둘을 같이 맞춰 준다.
create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid())
      or exists (
        select 1 from public.profiles p
         where p.user_id = auth.uid() and p.role = 'owner'
      );
$$;

-- 관리자 이상. 기존 정책이 전부 이 함수를 쓰고 있으므로 의미를 넓히기만 한다.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_owner()
      or exists (
        select 1 from public.profiles p
         where p.user_id = auth.uid() and p.role = 'admin'
      );
$$;

-- 기록관 이상.
create or replace function public.is_scout()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_admin()
      or exists (
        select 1 from public.profiles p
         where p.user_id = auth.uid() and p.role = 'scout'
      );
$$;

-- 감독 역할을 가지고 있는가. 어느 팀인지는 따지지 않는다.
create or replace function public.is_coach()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_admin()
      or exists (
        select 1 from public.profiles p
         where p.user_id = auth.uid() and p.role = 'coach'
      );
$$;

-- 그 팀의 감독인가. 선발 명단처럼 팀 단위로 막아야 하는 곳에 쓴다.
create or replace function public.is_coach_of(p_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_admin()
      or (p_team_id is not null and exists (
            select 1 from public.team_coaches tc
             where tc.team_id = p_team_id and tc.user_id = auth.uid()
          ));
$$;

-- 하위 호환. 기존 정책들이 쓰고 있다. 'staff' 를 'admin' 으로 옮겼으므로
-- 의미가 바뀌지 않는다.
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_admin();
$$;

-- 로그인한 사람의 역할. 화면에서 메뉴를 고를 때 쓴다.
create or replace function public.current_role_name()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when public.is_owner() then 'owner'
    else coalesce(
      (select p.role from public.profiles p where p.user_id = auth.uid()),
      'student')
  end;
$$;

-- 로그인한 감독이 맡은 팀 목록.
create or replace function public.my_coached_teams()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select tc.team_id from public.team_coaches tc where tc.user_id = auth.uid();
$$;

-- -----------------------------------------------------------------------------
-- 4. 역할 임명
--
-- 관리자는 student/scout/coach 까지, 최종관리자는 admin/owner 까지 준다.
-- 최종관리자가 한 명도 남지 않는 상태는 만들 수 없다. 그렇게 되면 아무도
-- 관리자를 임명할 수 없어 SQL 로 직접 고치는 수밖에 없다.
-- -----------------------------------------------------------------------------
create or replace function public.set_profile_role(p_user_id uuid, p_role text)
returns public.profiles
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles;
  v_was_owner boolean;
  v_owner_count int;
begin
  if p_role not in ('student', 'scout', 'coach', 'admin', 'owner') then
    raise exception '알 수 없는 역할입니다: %', p_role using errcode = '23514';
  end if;

  if p_role in ('admin', 'owner') then
    if not public.is_owner() then
      raise exception '관리자·최종관리자 임명은 최종관리자만 할 수 있습니다.'
        using errcode = '42501';
    end if;
  else
    if not public.is_admin() then
      raise exception '역할 변경은 관리자 이상만 할 수 있습니다.'
        using errcode = '42501';
    end if;
  end if;

  select exists (select 1 from public.admins a where a.user_id = p_user_id)
      or exists (select 1 from public.profiles p
                  where p.user_id = p_user_id and p.role = 'owner')
    into v_was_owner;

  -- 관리자는 최종관리자를 끌어내릴 수 없다. 그러지 않으면 권한 역전이 된다.
  if v_was_owner and p_role <> 'owner' and not public.is_owner() then
    raise exception '최종관리자의 역할은 최종관리자만 바꿀 수 있습니다.'
      using errcode = '42501';
  end if;

  if v_was_owner and p_role <> 'owner' then
    select count(*) into v_owner_count from (
      select a.user_id from public.admins a
      union
      select p.user_id from public.profiles p where p.role = 'owner'
    ) owners;
    if v_owner_count <= 1 then
      raise exception '최종관리자가 한 명도 남지 않게 됩니다. 먼저 다른 사람을 최종관리자로 임명하세요.'
        using errcode = '23514';
    end if;
  end if;

  update public.profiles
     set role = p_role
   where user_id = p_user_id
  returning * into v_profile;

  if not found then
    raise exception '해당 계정의 프로필이 없습니다.' using errcode = 'P0002';
  end if;

  -- admins 표와 어긋나지 않게 같이 맞춘다. 두 곳을 따로 두면 언젠가 갈라진다.
  if p_role = 'owner' then
    insert into public.admins (user_id) values (p_user_id)
    on conflict (user_id) do nothing;
  else
    delete from public.admins where user_id = p_user_id;
  end if;

  return v_profile;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. 감독 임명
-- -----------------------------------------------------------------------------
create or replace function public.assign_team_coach(p_team_id uuid, p_user_id uuid)
returns public.team_coaches
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.team_coaches;
begin
  if not public.is_admin() then
    raise exception '감독 임명은 관리자 이상만 할 수 있습니다.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.user_id = p_user_id) then
    raise exception '해당 계정의 프로필이 없습니다.' using errcode = 'P0002';
  end if;

  insert into public.team_coaches (team_id, user_id, assigned_by)
  values (p_team_id, p_user_id, auth.uid())
  on conflict (team_id, user_id)
    do update set assigned_by = excluded.assigned_by, assigned_at = now()
  returning * into v_row;

  -- 일반 학생이었다면 감독 역할로 올려 준다. 이미 기록관·관리자면 건드리지
  -- 않는다. 감독을 맡았다고 기록관 권한을 잃으면 안 된다.
  update public.profiles
     set role = 'coach'
   where user_id = p_user_id and role = 'student';

  return v_row;
end;
$$;

create or replace function public.remove_team_coach(p_team_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception '감독 해임은 관리자 이상만 할 수 있습니다.' using errcode = '42501';
  end if;
  delete from public.team_coaches
   where team_id = p_team_id and user_id = p_user_id;

  -- 맡은 팀이 하나도 없는 감독은 일반 학생으로 되돌린다.
  update public.profiles p
     set role = 'student'
   where p.user_id = p_user_id
     and p.role = 'coach'
     and not exists (select 1 from public.team_coaches tc where tc.user_id = p_user_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. RLS
-- -----------------------------------------------------------------------------
alter table public.team_coaches enable row level security;

-- 누가 어느 팀 감독인지는 숨길 정보가 아니다. 명단에 코치 이름이 뜨는 것과 같다.
drop policy if exists team_coaches_select_all on public.team_coaches;
create policy team_coaches_select_all on public.team_coaches
  for select using (true);

-- 쓰기는 위 함수로만. 직접 insert/update/delete 는 막는다.
drop policy if exists team_coaches_write_admin on public.team_coaches;
create policy team_coaches_write_admin on public.team_coaches
  for all using (public.is_admin()) with check (public.is_admin());

-- 영상 등록을 기록관과 감독에게 연다. 지금은 관리자만 가능하다.
drop policy if exists videos_insert_staff on public.videos;
drop policy if exists videos_write_recorder on public.videos;
create policy videos_write_recorder on public.videos
  for insert with check (public.is_scout() or public.is_coach());

drop policy if exists videos_update_recorder on public.videos;
create policy videos_update_recorder on public.videos
  for update using (public.is_scout() or public.is_coach())
  with check (public.is_scout() or public.is_coach());

-- -----------------------------------------------------------------------------
-- 7. 실행 권한
-- -----------------------------------------------------------------------------
grant execute on function public.is_owner() to anon, authenticated;
grant execute on function public.is_scout() to anon, authenticated;
grant execute on function public.is_coach() to anon, authenticated;
grant execute on function public.is_coach_of(uuid) to anon, authenticated;
grant execute on function public.current_role_name() to anon, authenticated;
grant execute on function public.my_coached_teams() to authenticated;
grant execute on function public.assign_team_coach(uuid, uuid) to authenticated;
grant execute on function public.remove_team_coach(uuid, uuid) to authenticated;
