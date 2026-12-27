-- 한 사람의 값이 모두를 멈추게 하는 문제 검사 (마이그레이션 shared_failures): 모르는 시간대, 비정상적인 글 첨부. 항상 rollback.
begin;
select set_config('t.u1', (select id::text from public.profiles where is_test order by created_at limit 1), true);
select set_config('t.u2', (select id::text from public.profiles where is_test order by created_at offset 1 limit 1), true);
update public.profiles set status = 'active', role = 'member', tz = 'Asia/Seoul', todo_alarm = true, created_at = now() - interval '3 days'
 where id in (current_setting('t.u1')::uuid, current_setting('t.u2')::uuid);

-- ── 1. 모르는 시간대 ───────────────────────────────────────────
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.u1'), 'role', 'authenticated')::text, true);
set local role authenticated;
update public.profiles set tz = 'Etc/Unknown' where id = current_setting('t.u1')::uuid;
insert into public.todos (title, time_of_day, mode, days, alarm_minutes) values ('u1 할 일', '09:00', 'days', '{0,1,2,3,4,5,6}', 10);
reset role;
do $$ begin
  assert (select tz from public.profiles where id = current_setting('t.u1')::uuid) = 'Asia/Seoul', '모르는 시간대는 Asia/Seoul로 저장해요';
end $$;
-- 알려진 시간대는 그대로
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.u2'), 'role', 'authenticated')::text, true);
set local role authenticated;
update public.profiles set tz = 'America/New_York' where id = current_setting('t.u2')::uuid;
reset role;
do $$ begin
  assert (select tz from public.profiles where id = current_setting('t.u2')::uuid) = 'America/New_York', '알려진 시간대는 바꾸지 않아요';
end $$;
-- 표에 이미 잘못된 값이 있어도 다른 회원의 할 일 알림은 만들어진다 (u2: 5분 뒤 할 일, 10분 전 알림)
create or replace function private.fix_profile_tz() returns trigger language plpgsql as $$ begin return new; end $$; -- 확인을 잠시 끈다 (rollback으로 되돌아온다)
update public.profiles set tz = 'x' where id = current_setting('t.u1')::uuid;
update public.profiles set tz = 'Asia/Seoul' where id = current_setting('t.u2')::uuid;
insert into public.todos (owner_id, title, time_of_day, mode, once_date, alarm_minutes)
select current_setting('t.u2')::uuid, 'u2 할 일', x::time, 'once', x::date, 10
  from (select (now() at time zone 'Asia/Seoul') + interval '5 minutes' as x) s;
select private.run_minutely();
do $$ begin
  assert (select count(*) from public.notifications where user_id = current_setting('t.u2')::uuid and kind = 'todo' and title like '%u2 할 일') = 1,
    '다른 회원의 시간대가 잘못돼도 내 할 일 알림은 와요';
end $$;

-- 할 일 단계가 실패해도 매분 작업은 끝까지 간다 (발송 정리 단계로 확인)
insert into public.notifications (user_id, kind, title, push_state, created_at)
values (current_setting('t.u2')::uuid, 'system', '멈춘 발송', 'sending', now() - interval '1 hour');
create or replace function private.enqueue_due_todo_alarms() returns int language plpgsql as $$ begin raise exception '시험용 실패'; end $$;
select private.run_minutely();
do $$ begin
  assert (select push_state from public.notifications where user_id = current_setting('t.u2')::uuid and title = '멈춘 발송') = 'failed',
    '할 일 단계가 실패해도 발송 단계는 돌아요';
end $$;

-- ── 2. 글 첨부의 모양 ──────────────────────────────────────────
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.u1'), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  u text := current_setting('t.u1');
  bad jsonb;
begin
  foreach bad in array array[
    '[null]'::jsonb, '["x"]'::jsonb, '[{}]'::jsonb, '[{"t":"img"}]'::jsonb,
    jsonb_build_array(jsonb_build_object('t', 'gif', 'path', u || '/a.jpg')),
    jsonb_build_array(jsonb_build_object('t', 'img', 'path', 'https://example.com/a.jpg')),
    jsonb_build_array(jsonb_build_object('t', 'img', 'path', current_setting('t.u2') || '/a.jpg')),
    jsonb_build_array(jsonb_build_object('t', 'img', 'path', u || '/../x/a.jpg')),
    jsonb_build_array(jsonb_build_object('t', 'img', 'path', u || '/a.jpg', 'thumb', 'https://example.com/t.jpg')),
    jsonb_build_array(jsonb_build_object('t', 'img', 'path', u || '/a.jpg', 'thumb', 3)),
    jsonb_build_array(jsonb_build_object('t', 'vid', 'path', u || '/a.mp4', 'dur', 'x')),
    (select jsonb_agg(jsonb_build_object('t', 'img', 'path', u || '/' || i || '.jpg')) from generate_series(1, 12) i)]
  loop
    begin
      insert into public.posts (cat, title, body, attach, media) values ('자유', '비정상 첨부', '본문', null, bad);
      raise exception 'SENTINEL 비정상적인 사진·동영상이 저장되면 안 돼요: %', bad;
    exception when others then
      if sqlerrm like 'SENTINEL%' then raise; end if;
      assert sqlerrm like '%확인해 주세요%', '안내 문구가 아니에요: ' || sqlerrm;
    end;
  end loop;
end $$;
do $$
declare
  u text := current_setting('t.u1');
  bad jsonb;
begin
  foreach bad in array array[
    '3'::jsonb, '[]'::jsonb, '{}'::jsonb, '{"kind":"zzz","label":"x"}'::jsonb,
    '{"kind":"weight","label":"x"}'::jsonb,
    '{"kind":"weight","label":"x","last":"1g","diff":"+1","pts":[null],"count":1}'::jsonb,
    '{"kind":"weight","label":{"a":1},"last":"1g","diff":"+1","pts":[1],"count":1}'::jsonb,
    '{"kind":"clutch","label":"x","n":1,"eggs":2,"fert":2,"hatched":{},"dead":0}'::jsonb,
    '{"kind":"line","label":"x","sire":"a","dam":"b"}'::jsonb,
    '{"kind":"health","label":"x"}'::jsonb,
    '{"kind":"health","label":"x","weights":[1],"lastW":"1 g","lastFed":null,"lastFedResult":null,"refuseStreak":0,"symptoms":[null],"vet":null,"photos":[]}'::jsonb,
    '{"kind":"health","label":"x","weights":[1],"lastW":"1 g","lastFed":null,"lastFedResult":null,"refuseStreak":0,"symptoms":[],"vet":{"d":1},"photos":[]}'::jsonb,
    '{"kind":"health","label":"x","weights":[1],"lastW":"1 g","lastFed":null,"lastFedResult":null,"refuseStreak":0,"symptoms":[],"vet":null,"photos":["https://example.com/a.jpg"]}'::jsonb]
  loop
    begin
      insert into public.posts (cat, title, body, attach, media) values ('자유', '비정상 기록', '본문', bad, '[]');
      raise exception 'SENTINEL 비정상적인 기록 첨부가 저장되면 안 돼요: %', bad;
    exception when others then
      if sqlerrm like 'SENTINEL%' then raise; end if;
      assert sqlerrm like '%확인해 주세요%', '안내 문구가 아니에요: ' || sqlerrm;
    end;
  end loop;
end $$;
-- 지금 운영 중인 화면이 보내는 모양은 모두 그대로 저장된다
do $$
declare
  u text := current_setting('t.u1');
  f text := gen_random_uuid()::text;
  good jsonb;
begin
  insert into public.posts (cat, title, body, attach, media) values ('자유', '정상 첨부', '본문', null, jsonb_build_array(
    jsonb_build_object('t', 'img', 'path', u || '/' || f || '/mfabc123.jpg', 'thumb', u || '/' || f || '/mfabc124.jpg', 'dur', 0),
    jsonb_build_object('t', 'vid', 'path', u || '/' || f || '/mfabc125.mov', 'dur', 12)));
  foreach good in array array[
    '{"kind":"weight","label":"두부 VE-1","last":"4.6 g","diff":"—","pts":[4.6],"count":1}'::jsonb,
    '{"kind":"clutch","label":"x","n":1,"eggs":2,"fert":2,"hatched":1,"dead":0}'::jsonb,
    '{"kind":"line","label":"x","sire":"미등록 미상","dam":"미등록 미상","coi":"0.00%"}'::jsonb,
    '{"kind":"health","label":"x","weights":[],"lastW":"—","lastFed":null,"lastFedResult":null,"refuseStreak":0,"symptoms":[],"vet":null,"photos":[]}'::jsonb,
    jsonb_build_object('kind', 'health', 'label', 'x', 'weights', '[1.5,2]'::jsonb, 'lastW', '2.0 g', 'lastFed', '2026-12-20', 'lastFedResult', '먹음',
      'refuseStreak', 1, 'symptoms', '[{"d":"2026-12-19","area":"눈","level":2,"note":""}]'::jsonb,
      'vet', '{"d":"2026-12-18","clinic":"","diagnosis":"장염"}'::jsonb, 'photos', jsonb_build_array(u || '/' || f || '/mf1.jpg'))]
  loop
    insert into public.posts (cat, title, body, attach, media) values ('Q&A', '정상 기록', '본문', good, '[]');
  end loop;
  assert (select count(*) from public.posts where author_id = u::uuid and title in ('정상 첨부', '정상 기록')) = 6, '정상 글 6개 저장';
end $$;
reset role;

rollback;
