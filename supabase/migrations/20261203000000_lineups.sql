-- =============================================================================
-- 선발 명단, 포메이션, 등번호
--
-- 감독이 경기마다 제출한다. 등번호가 여기 들어가는 것이 핵심이다.
-- (경기, 팀, 선수, 등번호) 를 알아야 영상에서 읽은 번호로 학생을 특정할 수
-- 있다. players.number 는 시즌 기본 번호로 두고, 경기마다 달라질 수 있는
-- 실제 번호는 lineup_entries.jersey_number 를 쓴다.
--
-- 인원수는 고정하지 않는다. 학교 경기는 7인제나 8인제가 흔하다.
-- =============================================================================

create table if not exists public.lineups (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  -- '2-3-1' 처럼 골키퍼를 뺀 숫자. 비워 둘 수 있다.
  formation text,
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz not null default now(),
  -- 잠그면 감독이 더 못 고친다. 관리자가 잠그고 푼다.
  locked_at timestamptz,
  unique (match_id, team_id)
);

create index if not exists lineups_match_idx on public.lineups (match_id);
create index if not exists lineups_team_idx on public.lineups (team_id);

create table if not exists public.lineup_entries (
  lineup_id uuid not null references public.lineups(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  jersey_number int not null check (jersey_number between 1 and 99),
  position text check (position in ('GK','DF','MF','FW')),
  is_starter boolean not null default true,
  -- 포메이션 그림 위의 자리. video_annotations 와 같은 0~1 좌표계를 쓴다.
  slot_x numeric(5,4),
  slot_y numeric(5,4),
  primary key (lineup_id, player_id),
  -- 한 경기에서 같은 번호를 두 명이 달 수 없다. 번호로 사람을 찾는 것이
  -- 이 표의 목적이므로 이 제약이 깨지면 의미가 없다.
  unique (lineup_id, jersey_number),
  constraint lineup_entries_slot_range check (
    (slot_x is null) = (slot_y is null)
    and (slot_x is null or (slot_x between 0 and 1 and slot_y between 0 and 1))
  )
);

create index if not exists lineup_entries_player_idx on public.lineup_entries (player_id);

-- -----------------------------------------------------------------------------
-- 포메이션 검사
--
-- '2-3-1' 이면 2+3+1=6 명에 골키퍼 1명을 더해 선발 7명이어야 한다. 숫자가
-- 맞지 않으면 둘 중 하나가 틀린 것이다. 제출 시점에 잡아 주지 않으면
-- 나중에 그림이 이상하게 그려지고 나서야 알게 된다.
-- -----------------------------------------------------------------------------
create or replace function public.formation_outfield_count(p_formation text)
returns int
language sql
immutable
as $$
  select case
    when p_formation is null or btrim(p_formation) = '' then null
    when p_formation !~ '^[0-9]+(-[0-9]+)*$' then -1
    else (select sum(part::int)::int from unnest(string_to_array(p_formation, '-')) part)
  end;
$$;

-- -----------------------------------------------------------------------------
-- 제출
--
-- 통째로 바꾼다. 한 번에 하나의 상태만 남기므로 중간에 끊겨 반쪽짜리 명단이
-- 남는 일이 없다.
--
-- p_entries 예:
--   [{"player_id":"...","jersey_number":7,"position":"FW","is_starter":true,
--     "slot_x":0.8,"slot_y":0.5}, ...]
-- -----------------------------------------------------------------------------
create or replace function public.submit_lineup(
  p_match_id uuid,
  p_team_id uuid,
  p_formation text,
  p_entries jsonb
)
returns public.lineups
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_lineup public.lineups;
  v_entry jsonb;
  v_player_id uuid;
  v_starters int := 0;
  v_dup text;
  v_outfield int;
  v_count int;
begin
  if not public.is_coach_of(p_team_id) then
    raise exception '그 팀의 감독만 선발 명단을 제출할 수 있습니다.' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.matches m
     where m.id = p_match_id and p_team_id in (m.team_a_id, m.team_b_id)
  ) then
    raise exception '그 팀은 이 경기에 출전하지 않습니다.' using errcode = '23514';
  end if;

  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) = 0 then
    raise exception '선수를 한 명 이상 넣어야 합니다.' using errcode = '23514';
  end if;

  v_outfield := public.formation_outfield_count(p_formation);
  if v_outfield = -1 then
    raise exception '포메이션은 2-3-1 처럼 숫자와 붙임표로만 적습니다: %', p_formation
      using errcode = '23514';
  end if;

  -- 들어온 목록 자체를 먼저 본다. 그러지 않으면 등번호가 겹칠 때 DB 의
  -- 제약 위반 메시지가 그대로 올라가, 감독에게는 무슨 말인지 알 수 없다.
  select string_agg(distinct num::text, ', ' order by num::text) into v_dup
    from (
      select (e ->> 'jersey_number')::int as num
        from jsonb_array_elements(p_entries) e
       group by 1 having count(*) > 1
    ) d(num);
  if v_dup is not null then
    raise exception '등번호가 겹칩니다: %번. 한 경기에서 같은 번호를 두 명이 달 수 없습니다.', v_dup
      using errcode = '23514';
  end if;

  select string_agg(distinct pid::text, ', ') into v_dup
    from (
      select (e ->> 'player_id') as pid
        from jsonb_array_elements(p_entries) e
       group by 1 having count(*) > 1
    ) d(pid);
  if v_dup is not null then
    raise exception '같은 선수가 두 번 들어 있습니다: %', v_dup using errcode = '23514';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_entries) e
     where (e ->> 'jersey_number') is null
        or (e ->> 'jersey_number') !~ '^[0-9]+$'
        or (e ->> 'jersey_number')::int not between 1 and 99
  ) then
    raise exception '등번호는 1~99 사이 숫자여야 합니다. 비어 있는 칸이 없는지 확인하세요.'
      using errcode = '23514';
  end if;

  -- 잠긴 명단은 관리자만 고친다.
  if exists (
    select 1 from public.lineups l
     where l.match_id = p_match_id and l.team_id = p_team_id
       and l.locked_at is not null
  ) and not public.is_admin() then
    raise exception '잠긴 명단입니다. 관리자에게 잠금 해제를 요청하세요.' using errcode = '42501';
  end if;

  insert into public.lineups (match_id, team_id, formation, submitted_by, submitted_at)
  values (p_match_id, p_team_id, nullif(btrim(coalesce(p_formation, '')), ''), auth.uid(), now())
  on conflict (match_id, team_id) do update
    set formation = excluded.formation,
        submitted_by = excluded.submitted_by,
        submitted_at = now()
  returning * into v_lineup;

  delete from public.lineup_entries where lineup_id = v_lineup.id;

  for v_entry in select * from jsonb_array_elements(p_entries) loop
    v_player_id := (v_entry ->> 'player_id')::uuid;

    -- 다른 팀 선수를 넣을 수 없다. 화면을 고쳐 보내도 여기서 막힌다.
    if not exists (
      select 1 from public.players p
       where p.id = v_player_id and p.team_id = p_team_id
    ) then
      raise exception '그 팀 소속이 아닌 선수가 있습니다: %', v_player_id
        using errcode = '23514';
    end if;

    insert into public.lineup_entries
      (lineup_id, player_id, jersey_number, position, is_starter, slot_x, slot_y)
    values (
      v_lineup.id,
      v_player_id,
      (v_entry ->> 'jersey_number')::int,
      nullif(v_entry ->> 'position', ''),
      coalesce((v_entry ->> 'is_starter')::boolean, true),
      (v_entry ->> 'slot_x')::numeric,
      (v_entry ->> 'slot_y')::numeric
    );

    if coalesce((v_entry ->> 'is_starter')::boolean, true) then
      v_starters := v_starters + 1;
    end if;
  end loop;

  if v_starters = 0 then
    raise exception '선발 선수가 한 명도 없습니다.' using errcode = '23514';
  end if;

  if v_outfield is not null and v_outfield + 1 <> v_starters then
    raise exception '포메이션 %(필드 %명 + 골키퍼 1명 = %명)과 선발 %명이 맞지 않습니다.',
      p_formation, v_outfield, v_outfield + 1, v_starters using errcode = '23514';
  end if;

  select count(*) into v_count from public.lineup_entries
   where lineup_id = v_lineup.id and position = 'GK' and is_starter;
  if v_count > 1 then
    raise exception '선발 골키퍼가 %명입니다. 한 명이어야 합니다.', v_count using errcode = '23514';
  end if;

  return v_lineup;
end;
$$;

-- 관리자가 잠그고 푼다. 경기가 끝난 뒤 명단이 바뀌면 기록이 틀어진다.
create or replace function public.set_lineup_lock(p_lineup_id uuid, p_locked boolean)
returns public.lineups
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_lineup public.lineups;
begin
  if not public.is_admin() then
    raise exception '명단 잠금은 관리자만 할 수 있습니다.' using errcode = '42501';
  end if;
  update public.lineups
     set locked_at = case when p_locked then now() else null end
   where id = p_lineup_id
  returning * into v_lineup;
  if not found then
    raise exception '명단을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;
  return v_lineup;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS
--
-- 경기 전에 상대 팀 명단이 그대로 보이면 곤란하다. 경기 날짜가 되기 전에는
-- 자기 팀 감독과 관리자만 보고, 그 뒤에는 모두 본다. 날짜가 없는 경기는
-- 언제 공개될지 알 수 없으므로 그냥 공개한다.
-- -----------------------------------------------------------------------------
alter table public.lineups enable row level security;
alter table public.lineup_entries enable row level security;

create or replace function public.lineup_is_public(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select m.match_date is null or m.match_date <= current_date
       from public.matches m where m.id = p_match_id),
    false);
$$;

drop policy if exists lineups_select on public.lineups;
create policy lineups_select on public.lineups
  for select using (
    public.lineup_is_public(match_id) or public.is_coach_of(team_id)
  );

drop policy if exists lineups_write_coach on public.lineups;
create policy lineups_write_coach on public.lineups
  for all using (public.is_coach_of(team_id)) with check (public.is_coach_of(team_id));

drop policy if exists lineup_entries_select on public.lineup_entries;
create policy lineup_entries_select on public.lineup_entries
  for select using (
    exists (select 1 from public.lineups l where l.id = lineup_id)
  );

drop policy if exists lineup_entries_write_coach on public.lineup_entries;
create policy lineup_entries_write_coach on public.lineup_entries
  for all using (
    exists (select 1 from public.lineups l
             where l.id = lineup_id and public.is_coach_of(l.team_id))
  ) with check (
    exists (select 1 from public.lineups l
             where l.id = lineup_id and public.is_coach_of(l.team_id))
  );

grant execute on function public.formation_outfield_count(text) to anon, authenticated;
grant execute on function public.lineup_is_public(uuid) to anon, authenticated;
grant execute on function public.submit_lineup(uuid, uuid, text, jsonb) to authenticated;
grant execute on function public.set_lineup_lock(uuid, boolean) to authenticated;
