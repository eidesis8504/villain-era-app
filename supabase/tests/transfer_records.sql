-- 분양 이전·혈통·하루 점검·기록 알림 검사 (마이그레이션 transfer_records). 항상 rollback.
begin;
select set_config('t.u1', (select id::text from public.profiles where is_test order by created_at limit 1), true);
select set_config('t.u2', (select id::text from public.profiles where is_test order by created_at offset 1 limit 1), true);
delete from public.animals where owner_id in (current_setting('t.u1')::uuid, current_setting('t.u2')::uuid);
delete from public.notifications where user_id in (current_setting('t.u1')::uuid, current_setting('t.u2')::uuid);
-- 받는 사람(u2)의 시간대는 UTC와 언제나 날짜가 다른 때가 있는 곳으로: 지금 UTC 날짜와 다른 쪽을 고른다
update public.profiles set status = 'active', role = 'member', tz = 'Asia/Seoul', created_at = now() - interval '3 days'
 where id in (current_setting('t.u1')::uuid, current_setting('t.u2')::uuid);
update public.profiles set tz = case when extract(hour from now() at time zone 'UTC') >= 10 then 'Pacific/Kiritimati' else 'Etc/GMT+12' end
 where id = current_setting('t.u2')::uuid;

-- 분양자 u1의 혈통: 증조(T) → 조부(S) → 어미(DAM) → 딸(KID)
insert into public.animals (owner_id, code, name, sex) values (current_setting('t.u1')::uuid, 'VE-TRTESTT001', '증조', 'M');
insert into public.animals (owner_id, code, name, sex, sire_id) select owner_id, 'VE-TRTESTS001', '조부', 'M', id from public.animals where code = 'VE-TRTESTT001' and owner_id = current_setting('t.u1')::uuid;
insert into public.animals (owner_id, code, name, sex, sire_id, morph) select owner_id, 'VE-TRTESTD001', '어미', 'F', id, '릴리화이트' from public.animals where code = 'VE-TRTESTS001' and owner_id = current_setting('t.u1')::uuid;
insert into public.animals (owner_id, code, name, sex, dam_id) select owner_id, 'VE-TRTESTK001', '딸', 'F', id from public.animals where code = 'VE-TRTESTD001' and owner_id = current_setting('t.u1')::uuid;
select set_config('t.' || lower(substr(code, 10, 1)), id::text, true) from public.animals where owner_id = current_setting('t.u1')::uuid;
insert into public.weights (owner_id, animal_id, measured_on, grams)
select current_setting('t.u1')::uuid, current_setting('t.d')::uuid, date '2026-01-01' + i * 7, 40 + (i % 2) * 3 from generate_series(0, 9) i;
insert into public.feedings (owner_id, animal_id, fed_on, result, food, amount) values
  (current_setting('t.u1')::uuid, current_setting('t.d')::uuid, '2026-02-01', 'ate', '귀뚜라미', '2마리'),
  (current_setting('t.u1')::uuid, current_setting('t.d')::uuid, '2026-02-01', 'ate', '귀뚜라미', '2마리'),
  (current_setting('t.u1')::uuid, current_setting('t.d')::uuid, '2026-02-03', 'refused', '귀뚜라미', '');

create function pg_temp.send(p_from text, p_animal text) returns text language plpgsql as $$
declare c text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_from, 'role', 'authenticated')::text, true);
  select code into c from public.create_transfer(p_animal::uuid, true, true, true, '');
  return c;
end $$;
create function pg_temp.take(p_to text, p_code text) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_to, 'role', 'authenticated')::text, true);
  return public.claim_transfer(p_code);
end $$;

-- ── 1. 딸을 먼저 받고 어미를 나중에 받는다 ─────────────────────────
select set_config('t.kid2', pg_temp.take(current_setting('t.u2'), pg_temp.send(current_setting('t.u1'), current_setting('t.k')))::text, true);
delete from public.notifications where user_id = current_setting('t.u2')::uuid;
select set_config('t.c_dam', pg_temp.send(current_setting('t.u1'), current_setting('t.d')), true);
select set_config('t.dam2', pg_temp.take(current_setting('t.u2'), current_setting('t.c_dam'))::text, true);
do $$
declare d public.animals; k public.animals;
begin
  select * into d from public.animals where id = current_setting('t.dam2')::uuid;
  select * into k from public.animals where id = current_setting('t.kid2')::uuid;
  assert k.dam_id = d.id, '먼저 받은 딸의 어미가 나중에 받은 어미와 같은 개체여야 해요';
  assert d.code = 'VE-TRTESTD001' and d.status = 'keeping' and d.morph = '릴리화이트', '같은 ID로 사육 중이 돼요: ' || d.code || ' ' || d.status;
  assert (select count(*) from public.animals where owner_id = d.owner_id and name = '어미') = 1, '어미가 두 마리로 늘면 안 돼요';
  assert (select count(*) from public.weights where animal_id = d.id) = 10 and (select count(*) from public.feedings where animal_id = d.id) = 3, '기록 복사';
end $$;
-- 이미 있던 조부(외부)의 비어 있던 부모(증조)가 두 번째 이전에서 채워진다
do $$ begin
  assert (select t.code from public.animals d join public.animals s on s.id = d.sire_id join public.animals t on t.id = s.sire_id
           where d.owner_id = current_setting('t.u2')::uuid and d.name = '어미') = 'VE-TRTESTT001', '조부의 부모가 채워져야 해요';
end $$;
-- 복사한 옛 체중으로는 알리지 않는다
do $$ begin
  assert (select count(*) from public.notifications where user_id = current_setting('t.u2')::uuid and kind = 'weight') = 0, '분양받을 때 체중 알림이 쌓이면 안 돼요';
end $$;
-- 직접 적은 체중 감소는 그대로 알린다
insert into public.weights (owner_id, animal_id, measured_on, grams) values (current_setting('t.u2')::uuid, current_setting('t.dam2')::uuid, '2026-06-01', 30);
do $$ begin
  assert (select count(*) from public.notifications where user_id = current_setting('t.u2')::uuid and kind = 'weight') = 1, '직접 적은 체중 감소는 알려요';
end $$;
-- 받은 날짜는 받는 사람의 시간대
do $$ begin
  assert (select origin ->> 'received_on' from public.animals where id = current_setting('t.dam2')::uuid)
         = (now() at time zone (select tz from public.profiles where id = current_setting('t.u2')::uuid))::date::text, '받은 날짜는 받는 사람의 오늘';
end $$;
-- 응답을 받지 못해 다시 누르면 받은 개체를 그대로 돌려준다. 다른 사람은 여전히 못 받는다
do $$ begin
  assert pg_temp.take(current_setting('t.u2'), current_setting('t.c_dam')) = current_setting('t.dam2')::uuid, '같은 사람이 다시 받으면 같은 개체';
  assert public.preview_transfer(current_setting('t.c_dam')) ->> 'my_animal_id' = current_setting('t.dam2'), '미리 보기에 받은 개체';
  assert (select count(*) from public.weights where animal_id = current_setting('t.dam2')::uuid) = 11, '다시 눌러도 기록이 늘지 않아요';
end $$;
select set_config('t.u3', (select id::text from public.profiles where is_test order by created_at offset 2 limit 1), true);
update public.profiles set status = 'active' where id = current_setting('t.u3')::uuid;
do $$ begin
  begin
    perform pg_temp.take(current_setting('t.u3'), current_setting('t.c_dam'));
    raise exception 'SENTINEL 다른 사람은 이미 쓴 코드로 받을 수 없어야 해요';
  exception when others then
    if sqlerrm like 'SENTINEL%' then raise; end if;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('t.u3'), 'role', 'authenticated')::text, true);
  assert public.preview_transfer(current_setting('t.c_dam')) ->> 'my_animal_id' is null, '다른 사람에게는 받은 개체를 알려 주지 않아요';
end $$;

-- ── 2. 분양했던 개체가 처음 주인에게 돌아온다 ──────────────────────
select set_config('t.dam1', pg_temp.take(current_setting('t.u1'), pg_temp.send(current_setting('t.u2'), current_setting('t.dam2')))::text, true);
do $$ begin
  assert current_setting('t.dam1') = current_setting('t.d'), '돌아온 개체는 원래 개체를 이어 써요';
  assert (select status from public.animals where id = current_setting('t.d')::uuid) = 'keeping', '다시 사육 중';
  assert (select count(*) from public.feedings where animal_id = current_setting('t.d')::uuid) = 3, '급여 기록이 두 번 들어가면 안 돼요';
  assert (select count(*) from public.weights where animal_id = current_setting('t.d')::uuid) = 11, '새 체중만 더해져요';
end $$;
-- 지금 키우는 다른 개체와 ID가 같으면 예전처럼 새 ID로 받는다
insert into public.animals (owner_id, code, name) values (current_setting('t.u2')::uuid, 'VE-TRSAME0001', '내 개체'), (current_setting('t.u1')::uuid, 'VE-TRSAME0001', '남의 개체');
do $$
declare n uuid;
begin
  n := pg_temp.take(current_setting('t.u2'), pg_temp.send(current_setting('t.u1'), (select id::text from public.animals where owner_id = current_setting('t.u1')::uuid and code = 'VE-TRSAME0001')));
  assert (select code from public.animals where id = n) <> 'VE-TRSAME0001', '키우는 개체를 덮어쓰면 안 돼요';
  assert (select name from public.animals where owner_id = current_setting('t.u2')::uuid and code = 'VE-TRSAME0001') = '내 개체', '내 개체는 그대로';
end $$;

-- ── 3. 상태를 되돌리면 옛 코드는 취소된다 ─────────────────────────
insert into public.animals (owner_id, code, name) values (current_setting('t.u1')::uuid, 'VE-TRCANCEL01', '취소');
select set_config('t.x', (select id::text from public.animals where code = 'VE-TRCANCEL01' and owner_id = current_setting('t.u1')::uuid), true);
select set_config('t.c1', pg_temp.send(current_setting('t.u1'), current_setting('t.x')), true);
set local role authenticated;
update public.animals set status = 'keeping' where id = current_setting('t.x')::uuid;
reset role;
select set_config('t.c2', pg_temp.send(current_setting('t.u1'), current_setting('t.x')), true);
do $$ begin
  assert (select canceled_at is not null from public.transfers where code = current_setting('t.c1')), '사육 중으로 되돌리면 옛 코드는 취소';
  assert (select canceled_at is null from public.transfers where code = current_setting('t.c2')), '새 코드는 살아 있어요';
end $$;

-- ── 4. 연속 거부 알림 ────────────────────────────────────────
insert into public.animals (owner_id, code, name) values (current_setting('t.u1')::uuid, 'VE-TRFEED0001', '거부'), (current_setting('t.u1')::uuid, 'VE-TRFEED0002', '같은날');
select set_config('t.f1', (select id::text from public.animals where code = 'VE-TRFEED0001' and owner_id = current_setting('t.u1')::uuid), true);
select set_config('t.f2', (select id::text from public.animals where code = 'VE-TRFEED0002' and owner_id = current_setting('t.u1')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.u1'), 'role', 'authenticated')::text, true);
set local role authenticated;
-- '확인 못함'으로 남겼다가 '거부'로 고친다
insert into public.feedings (animal_id, fed_on, result) values
  (current_setting('t.f1')::uuid, '2026-12-20', 'refused'), (current_setting('t.f1')::uuid, '2026-12-22', 'refused'), (current_setting('t.f1')::uuid, '2026-12-24', 'unknown');
update public.feedings set result = 'refused', note = '' where animal_id = current_setting('t.f1')::uuid and fed_on = '2026-12-24';
update public.feedings set result = 'refused', note = '메모만 고침' where animal_id = current_setting('t.f1')::uuid and fed_on = '2026-12-24';
do $$ begin
  assert (select count(*) from public.notifications where dedupe_key like 'feed-refuse:' || current_setting('t.f1') || ':%') = 1, '거부로 고쳐도 알림 1번';
end $$;
-- 같은 날 먹고 나서 거부한 것도 센다
insert into public.feedings (animal_id, fed_on, result) values (current_setting('t.f2')::uuid, '2026-12-20', 'ate');
insert into public.feedings (animal_id, fed_on, result) values (current_setting('t.f2')::uuid, '2026-12-20', 'refused');
insert into public.feedings (animal_id, fed_on, result) values (current_setting('t.f2')::uuid, '2026-12-22', 'refused');
insert into public.feedings (animal_id, fed_on, result) values (current_setting('t.f2')::uuid, '2026-12-24', 'refused');
do $$ begin
  assert (select count(*) from public.notifications where dedupe_key like 'feed-refuse:' || current_setting('t.f2') || ':%:3') = 1, '같은 날 먹은 뒤의 거부도 세요';
end $$;
reset role;

-- ── 5. 폐사 기록을 이어 적는다 ─────────────────────────────────
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.u1'), 'role', 'authenticated')::text, true);
insert into public.clutches (owner_id, dam_id, seq, laid_on, eggs, fertile) values (current_setting('t.u1')::uuid, current_setting('t.d')::uuid, 1, '2026-10-01', 4, 4);
select set_config('t.cl', (select id::text from public.clutches where dam_id = current_setting('t.d')::uuid), true);
select public.record_hatch(current_setting('t.cl')::uuid, 0, 1, '2026-11-10', '곰팡이');
do $$ begin
  assert (select dead_note from public.clutches where id = current_setting('t.cl')::uuid) = '곰팡이', '첫 폐사는 적은 그대로';
end $$;
select public.record_hatch(current_setting('t.cl')::uuid, 0, 1, '2026-12-01', '함몰');
do $$ begin
  assert (select dead_note from public.clutches where id = current_setting('t.cl')::uuid) = '곰팡이(26.11.10) / 함몰', '앞의 사유와 날짜가 남아요: '
    || (select dead_note from public.clutches where id = current_setting('t.cl')::uuid);
end $$;
select public.record_hatch(current_setting('t.cl')::uuid, 0, 1, '2026-12-02', repeat('가', 100));
do $$ begin
  assert (select char_length(dead_note) = 100 and dead = 3 from public.clutches where id = current_setting('t.cl')::uuid), '100자를 넘지 않아요';
end $$;

-- ── 6. 하루 점검 ────────────────────────────────────────────
update public.profiles set tz = 'Asia/Seoul' where id = current_setting('t.u1')::uuid;
select set_config('t.today', (now() at time zone 'Asia/Seoul')::date::text, true);
insert into public.animals (owner_id, code, name, sex, status) values
  (current_setting('t.u1')::uuid, 'VE-TRDEAD0001', '폐사', 'F', 'dead'), (current_setting('t.u1')::uuid, 'VE-TRSOLD0001', '분양', 'F', 'sold'),
  (current_setting('t.u1')::uuid, 'VE-TRKEEP0001', '재진', 'F', 'keeping');
insert into public.vet_visits (owner_id, animal_id, visited_on, next_visit)
select owner_id, id, current_setting('t.today')::date - 7, current_setting('t.today')::date + 1 from public.animals
 where owner_id = current_setting('t.u1')::uuid and code in ('VE-TRDEAD0001', 'VE-TRSOLD0001', 'VE-TRKEEP0001');
insert into public.breeders (owner_id, female_id, gravid_on, lay_expected_on)
select owner_id, id, current_setting('t.today')::date - 11, current_setting('t.today')::date + 3 from public.animals
 where owner_id = current_setting('t.u1')::uuid and code in ('VE-TRDEAD0001', 'VE-TRSOLD0001', 'VE-TRKEEP0001');
-- 급여 기록 없이 등록한 개체: 한국 08:00 등록(UTC로는 전날), 주기 3일, 오늘이 6일째 → 아직 알리지 않는다
insert into public.animals (owner_id, code, name, feed_every_days, created_at) values
  (current_setting('t.u1')::uuid, 'VE-TRGAP00001', '공백', 3, ((current_setting('t.today')::date - 6) + time '08:00') at time zone 'Asia/Seoul');
delete from public.notifications where user_id = current_setting('t.u1')::uuid;
select private.run_daily();
do $$ begin
  assert (select count(*) from public.notifications where user_id = current_setting('t.u1')::uuid and kind = 'health') = 1, '재진 알림은 사육 중인 개체만';
end $$;
do $$ begin
  assert (select count(*) from public.notifications where user_id = current_setting('t.u1')::uuid and dedupe_key like 'lay-due:%') = 1, '산란 알림은 사육 중인 개체만';
end $$;
do $$ begin
  assert (select count(*) from public.notifications where user_id = current_setting('t.u1')::uuid and dedupe_key like 'feed-gap:%'
            and link = '/animals/' || (select id from public.animals where code = 'VE-TRGAP00001')) = 0, '등록일은 사용자 시간대로 세요';
end $$;
-- 알림을 받은 뒤 재진일을 바꾸면 새 날짜 전날에 다시 알린다 (어제 알림이 나간 것처럼 방문 기록의 날짜를 하루 당겼다가 내일로 되돌린다)
do $$
declare v bigint;
begin
  select v.id into v from public.vet_visits v join public.animals a on a.id = v.animal_id where a.code = 'VE-TRKEEP0001' and a.owner_id = current_setting('t.u1')::uuid;
  update public.notifications set dedupe_key = replace(dedupe_key, (current_setting('t.today')::date + 1)::text, current_setting('t.today'))
   where user_id = current_setting('t.u1')::uuid and kind = 'health';
  perform private.run_daily();
  perform private.run_daily();
  assert (select count(*) from public.notifications where user_id = current_setting('t.u1')::uuid and kind = 'health') = 2, '미룬 재진일에도 한 번 알려요';
end $$;

-- ── 7. 분양 글의 사진 ───────────────────────────────────────
insert into public.animals (owner_id, code, name, photo_path) values (current_setting('t.u1')::uuid, 'VE-TRPHOTO001', '사진', current_setting('t.u1') || '/old-o.jpg');
select set_config('t.ph', (select id::text from public.animals where code = 'VE-TRPHOTO001' and owner_id = current_setting('t.u1')::uuid), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.u1'), 'role', 'authenticated')::text, true);
set local role authenticated;
select set_config('t.tok', public.share_animal(current_setting('t.ph')::uuid), true);
insert into public.posts (cat, title, body, attach) values ('분양·홍보', '사진 시험', '본문',
  jsonb_build_object('kind', 'adopt', 'mode', 'sale', 'seller', '{"type":"person"}'::jsonb, 'resume', current_setting('t.tok')));
select public.unshare_animal(current_setting('t.ph')::uuid);
update public.animals set photo_path = current_setting('t.u1') || '/new-o.jpg' where id = current_setting('t.ph')::uuid;
do $$ begin
  assert (select attach #>> '{animal,photo_path}' from public.posts where title = '사진 시험') = current_setting('t.u1') || '/new-o.jpg', '사진을 바꾸면 분양 글도 바뀌어요';
end $$;
delete from public.animals where id = current_setting('t.ph')::uuid;
do $$ begin
  assert (select attach -> 'animal' -> 'photo_path' = 'null'::jsonb and attach #>> '{animal,name}' = '사진' from public.posts where title = '사진 시험'),
    '개체를 지우면 분양 글의 사진만 비워요';
end $$;
reset role;

-- ── 8. 이력서의 체중 요약 ────────────────────────────────────
insert into public.animals (owner_id, code, name) values (current_setting('t.u1')::uuid, 'VE-TRWEIGHT01', '체중');
insert into public.weights (owner_id, animal_id, measured_on, grams)
select a.owner_id, a.id, date '2025-01-01' + i, 10 + i from public.animals a, generate_series(0, 249) i where a.code = 'VE-TRWEIGHT01' and a.owner_id = current_setting('t.u1')::uuid;
select set_config('t.tok2', public.share_animal((select id from public.animals where code = 'VE-TRWEIGHT01' and owner_id = current_setting('t.u1')::uuid)), true);
do $$
declare r jsonb := public.get_resume(current_setting('t.tok2'));
begin
  assert jsonb_array_length(r -> 'weights') = 200, '목록은 200회까지 그대로';
  assert (r ->> 'weight_count')::int = 250 and (r #>> '{weight_first,g}')::numeric = 10, '전체 횟수와 첫 측정값: ' || coalesce(r ->> 'weight_count', '없음');
end $$;

-- 계정 삭제(연쇄 삭제)가 새 트리거에 막히지 않는다
update public.animals set photo_path = 'x/y.jpg' where owner_id = current_setting('t.u1')::uuid;
delete from auth.users where id = current_setting('t.u1')::uuid;
do $$ begin
  assert not exists (select 1 from public.animals where owner_id = current_setting('t.u1')::uuid), '계정을 지우면 개체도 지워져요';
end $$;

rollback;
