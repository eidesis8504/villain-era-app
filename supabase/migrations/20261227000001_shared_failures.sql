-- VILLAIN ERA · 한 사람의 값 때문에 모두가 멈추는 문제 막기 (2026-12-27)
-- 1) Postgres가 모르는 시간대 값 하나가 매분 작업을 멈춰 모든 할 일 알림과 기기 알림이 끊기던 문제
-- 2) 비정상적인 첨부(media·attach)가 든 글 하나가 모든 회원의 커뮤니티 화면을 멈추던 문제
-- 추가형 변경이다: 지금 운영 중인 화면은 그대로 동작한다. 두 번 실행해도 결과가 같다.

-- ─────────────────────────────────────────────────────────────
-- 기존 자료를 고칠 때 고치기 전 값을 남겨 두는 표 (되돌릴 때 쓴다. API로는 보이지 않는다)
-- ─────────────────────────────────────────────────────────────
create table if not exists private.repair_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  what text not null,
  row_id uuid not null,
  before jsonb not null
);
revoke all on table private.repair_log from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- 시간대: 모르는 이름이면 Asia/Seoul
-- ─────────────────────────────────────────────────────────────
create or replace function private.safe_tz(p_tz text)
returns text
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_tz is null then
    return 'Asia/Seoul';
  end if;
  perform now() at time zone p_tz;
  return p_tz;
exception when others then
  return 'Asia/Seoul';
end;
$$;

create or replace function private.fix_profile_tz()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.tz := private.safe_tz(new.tz);
  return new;
end;
$$;

create or replace trigger profiles_fix_tz
  before insert or update of tz on public.profiles
  for each row execute function private.fix_profile_tz();

with bad as (
  select id, tz from public.profiles where tz <> private.safe_tz(tz)
), logged as (
  insert into private.repair_log (what, row_id, before)
  select 'profiles.tz', id, jsonb_build_object('tz', tz) from bad
)
update public.profiles p set tz = 'Asia/Seoul' from bad where p.id = bad.id;

-- 할 일 알림: 시간대를 한 번 더 확인하고 쓴다 (그 밖의 본문은 push_cron과 같다)
create or replace function private.enqueue_due_todo_alarms()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  n int;
begin
  with p as materialized (
    select pr.id, private.safe_tz(pr.tz) as tz
      from public.profiles pr
     where pr.status = 'active' and pr.todo_alarm
       and exists (select 1 from public.todos x where x.owner_id = pr.id and x.alarm_minutes > 0)
  )
  insert into public.notifications (user_id, kind, title, body, link, dedupe_key, push_state)
  select
    t.owner_id,
    'todo',
    '할 일 알림 · ' || t.title,
    case when d.day > (now() at time zone p.tz)::date then '내일 ' else '' end
      || to_char(t.time_of_day, 'HH24:MI') || ' 예정 · '
      || case t.alarm_minutes when 10 then '10분 전' when 30 then '30분 전' else '1일 전' end || ' 알림',
    '/todo',
    'todo:' || t.id || ':' || d.day || ':' || to_char(t.time_of_day, 'HH24MI') || ':' || t.alarm_minutes,
    case when exists (select 1 from public.push_subscriptions s where s.user_id = t.owner_id)
         then 'pending' else 'none' end
  from public.todos t
  join p on p.id = t.owner_id
  cross join lateral (
    select ((now() at time zone p.tz)::date + k) as day from generate_series(0, 1) k
  ) d
  where t.alarm_minutes > 0
    and (
      (t.mode = 'once' and t.once_date = d.day)
      or (t.mode = 'days' and extract(dow from d.day)::smallint = any (t.days))
    )
    and not exists (select 1 from public.todo_checks c where c.todo_id = t.id and c.day = d.day)
    and ((d.day + t.time_of_day) at time zone p.tz) - make_interval(mins => t.alarm_minutes) <= now()
    and ((d.day + t.time_of_day) at time zone p.tz) - make_interval(mins => t.alarm_minutes) > now() - interval '15 minutes'
  on conflict (user_id, dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- 매분 작업: 앞 단계가 실패해도 기기 알림 발송은 계속한다.
-- 연결 코드 시도 기록은 한 시간에 한 번, 하루가 지난 것을 지운다 (개인정보 처리방침의 '하루 뒤 삭제')
create or replace function private.run_minutely()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform private.enqueue_due_todo_alarms();
  exception when others then
    raise warning 'enqueue_due_todo_alarms: %', sqlerrm;
  end;
  if extract(minute from now()) = 0 then
    begin
      delete from private.device_link_attempts where at < now() - interval '1 day';
    exception when others then
      raise warning 'device_link_attempts: %', sqlerrm;
    end;
  end if;
  perform private.kick_push_dispatch();
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 글의 첨부: 화면이 읽을 수 있는 모양만 저장한다
-- ─────────────────────────────────────────────────────────────

-- 사진·동영상 1개의 모양: {t: 'img'|'vid', path, thumb?, dur?}
create or replace function private.media_item_ok(m jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    jsonb_typeof(m) = 'object'
    and jsonb_typeof(m -> 't') = 'string' and m ->> 't' in ('img', 'vid')
    and jsonb_typeof(m -> 'path') = 'string'
    and coalesce(jsonb_typeof(m -> 'thumb'), 'null') in ('null', 'string')
    and coalesce(jsonb_typeof(m -> 'dur'), 'null') in ('null', 'number'), false);
$$;

-- 기록 첨부의 모양 (src/data/community.ts의 Attach와 같다). 모르는 종류는 받지 않는다
create or replace function private.attach_ok(t jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
  e jsonb;
begin
  if t is null then
    return true;
  end if;
  if jsonb_typeof(t) <> 'object' then
    return false;
  end if;
  if t ->> 'kind' = 'adopt' then
    -- 분양 카드는 on_adopt_post가 서버에서 다시 만든다
    return coalesce(jsonb_typeof(t -> 'seller') = 'object' and t ->> 'mode' in ('sale', 'show')
                    and coalesce(jsonb_typeof(t -> 'animal'), 'null') in ('null', 'object'), false);
  end if;
  if jsonb_typeof(t -> 'label') is distinct from 'string' then
    return false;
  end if;
  case t ->> 'kind'
    when 'weight' then
      if jsonb_typeof(t -> 'last') is distinct from 'string' or jsonb_typeof(t -> 'diff') is distinct from 'string'
         or jsonb_typeof(t -> 'count') is distinct from 'number' or jsonb_typeof(t -> 'pts') is distinct from 'array' then
        return false;
      end if;
      return not exists (select 1 from jsonb_array_elements(t -> 'pts') x where jsonb_typeof(x) <> 'number');
    when 'clutch' then
      foreach k in array array['n', 'eggs', 'fert', 'hatched', 'dead'] loop
        if jsonb_typeof(t -> k) is distinct from 'number' then
          return false;
        end if;
      end loop;
      return true;
    when 'line' then
      foreach k in array array['sire', 'dam', 'coi'] loop
        if jsonb_typeof(t -> k) is distinct from 'string' then
          return false;
        end if;
      end loop;
      return true;
    when 'health' then
      if jsonb_typeof(t -> 'weights') is distinct from 'array' or jsonb_typeof(t -> 'symptoms') is distinct from 'array'
         or coalesce(jsonb_typeof(t -> 'photos'), 'null') not in ('null', 'array')
         or jsonb_typeof(t -> 'lastW') is distinct from 'string' or jsonb_typeof(t -> 'refuseStreak') is distinct from 'number'
         or coalesce(jsonb_typeof(t -> 'lastFed'), 'null') not in ('null', 'string')
         or coalesce(jsonb_typeof(t -> 'lastFedResult'), 'null') not in ('null', 'string') then
        return false;
      end if;
      if exists (select 1 from jsonb_array_elements(t -> 'weights') x where jsonb_typeof(x) <> 'number') then
        return false;
      end if;
      if jsonb_typeof(t -> 'photos') = 'array'
         and exists (select 1 from jsonb_array_elements(t -> 'photos') x where jsonb_typeof(x) <> 'string') then
        return false;
      end if;
      for e in select x from jsonb_array_elements(t -> 'symptoms') x loop
        if jsonb_typeof(e -> 'd') is distinct from 'string' or jsonb_typeof(e -> 'area') is distinct from 'string'
           or jsonb_typeof(e -> 'level') is distinct from 'number'
           or coalesce(jsonb_typeof(e -> 'note'), 'null') not in ('null', 'string') then
          return false;
        end if;
      end loop;
      e := t -> 'vet';
      return coalesce(jsonb_typeof(e), 'null') = 'null'
        or (jsonb_typeof(e) = 'object' and coalesce(jsonb_typeof(e -> 'd'), '') = 'string'
            and coalesce(jsonb_typeof(e -> 'clinic'), 'null') in ('null', 'string')
            and coalesce(jsonb_typeof(e -> 'diagnosis'), 'null') in ('null', 'string'));
    else
      return false;
  end case;
end;
$$;

-- 새 글: 모양이 맞고, 파일은 글쓴이 폴더의 것만 (바깥 주소를 넣어 다른 회원의 기기가 불러오게 할 수 없다)
create or replace function private.check_post_files()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path constant text := '^' || new.author_id || '/[A-Za-z0-9_./-]+$';
  m jsonb;
  p text;
begin
  if jsonb_typeof(new.attach) = 'null' then
    new.attach := null;
  end if;
  if jsonb_typeof(new.media) is distinct from 'array' or jsonb_array_length(new.media) > 11
     or octet_length(new.media::text) > 8000 then
    raise exception '첨부한 사진·동영상을 확인해 주세요';
  end if;
  for m in select x from jsonb_array_elements(new.media) x loop
    if not private.media_item_ok(m) or m ->> 'path' !~ v_path or coalesce(m ->> 'thumb', m ->> 'path') !~ v_path
       or strpos(m ->> 'path', '..') > 0 or strpos(coalesce(m ->> 'thumb', ''), '..') > 0 then
      raise exception '첨부한 사진·동영상을 확인해 주세요';
    end if;
  end loop;
  if not private.attach_ok(new.attach) or octet_length(new.attach::text) > 64000 then
    raise exception '첨부한 기록을 확인해 주세요';
  end if;
  if new.attach ->> 'kind' = 'health' and jsonb_typeof(new.attach -> 'photos') = 'array' then
    if jsonb_array_length(new.attach -> 'photos') > 10 then
      raise exception '첨부한 사진·동영상을 확인해 주세요';
    end if;
    for p in select x from jsonb_array_elements_text(new.attach -> 'photos') x loop
      if p !~ v_path or strpos(p, '..') > 0 then
        raise exception '첨부한 사진·동영상을 확인해 주세요';
      end if;
    end loop;
  end if;
  return new;
end;
$$;

-- 트리거는 이름 순서로 돈다: 분양 카드를 만드는 posts_adopt 다음에 확인한다
create or replace trigger posts_check_files
  before insert on public.posts
  for each row execute function private.check_post_files();

-- 이미 저장된 글: 화면을 멈추게 하는 첨부만 걷어 낸다
with bad as (
  select p.id, p.media, p.attach from public.posts p
   where exists (select 1 from jsonb_array_elements(p.media) m where not private.media_item_ok(m))
      or not private.attach_ok(p.attach)
), logged as (
  insert into private.repair_log (what, row_id, before)
  select 'posts.files', id, jsonb_build_object('media', media, 'attach', attach) from bad
)
update public.posts p
   set media = coalesce((select jsonb_agg(m order by o) from jsonb_array_elements(p.media) with ordinality x(m, o)
                          where private.media_item_ok(m)), '[]'::jsonb),
       attach = case when private.attach_ok(p.attach) then p.attach end
  from bad
 where p.id = bad.id;

revoke all on function private.safe_tz(text), private.fix_profile_tz(), private.enqueue_due_todo_alarms(), private.run_minutely(),
  private.media_item_ok(jsonb), private.attach_ok(jsonb), private.check_post_files() from public, anon, authenticated;
