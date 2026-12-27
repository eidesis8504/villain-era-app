-- 금칙어·신고 처리·커뮤니티 검사 (마이그레이션 moderation_community). 항상 rollback.
begin;
select set_config('t.u1', (select id::text from public.profiles where is_test order by created_at limit 1), true);
select set_config('t.u2', (select id::text from public.profiles where is_test order by created_at offset 1 limit 1), true);
select set_config('t.u3', (select id::text from public.profiles where is_test order by created_at offset 2 limit 1), true);
select set_config('t.u4', (select id::text from public.profiles where is_test order by created_at offset 3 limit 1), true);
delete from public.animals where owner_id = current_setting('t.u3')::uuid;
delete from public.todos where owner_id = current_setting('t.u3')::uuid;
update public.profiles set status = 'active', role = 'member', created_at = now() - interval '3 days'
 where id in (current_setting('t.u1')::uuid, current_setting('t.u2')::uuid, current_setting('t.u3')::uuid);
update public.profiles set status = 'active', role = 'admin', created_at = now() - interval '3 days' where id = current_setting('t.u4')::uuid;

create function pg_temp.be(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.alerts() returns bigint language sql as $$
  select count(*) from public.notifications where user_id = current_setting('t.u4')::uuid and dedupe_key like 'report:%';
$$;

-- ── 1. 금칙어 ──────────────────────────────────────────────
do $$
declare s text;
begin
  foreach s in array array['혹시 팔 생각 있으신가요?', '혹시 팔렸나요?', '혹시팔렸나요', '다시 팔게 됐어요', '즉시 팔아요', '급여 기록 3개 새 기록 추가', '날씨 발표',
    '김 씨 발표 자료', '도마뱀 감염병 예방', '전염병 소식', '질병 신고 방법', '질병신고 방법', '2시 팔레트', E'몇 시\n팔아요?',
    '이 병 신고해야 하나요', '이끼 씨 발아율', '그 개 새 기록 남겨요'] loop
    assert not private.has_banned(s), '평범한 문장이 걸리면 안 돼요: ' || s;
  end loop;
end $$;
do $$
declare s text;
begin
  foreach s in array array['씨발', '이런씨발놈', '아 시팔', '시 팔', '이 병신아', '병 신', '병신!', '염병하네', '개새끼야', '개 새 끼', '이 개 새끼 봐', 'ㅅㅂ', '진짜 ㅅ ㅂ', '지 랄!',
    '이 미친 놈들아', '미친 년이', '개 새끼야', '저 개 새끼는', '니 애미는', '씨 발놈아', '병 신같은'] loop
    assert private.has_banned(s), '욕설은 계속 막아야 해요: ' || s;
  end loop;
  -- 기호가 든 금칙어도 글자 그대로 찾는다
  insert into public.banned_words (word) values ('a.b*');
  assert private.has_banned('x a. b* y') and private.has_banned('A.B*') and not private.has_banned('axb'), '기호가 든 금칙어';
end $$;

-- ── 2. 기각하면 자동으로 숨긴 글이 다시 보인다 ─────────────────────
insert into public.posts (author_id, cat, title) values (current_setting('t.u1')::uuid, '자유', '신고 시험 글');
select set_config('t.p', (select id::text from public.posts where title = '신고 시험 글' and author_id = current_setting('t.u1')::uuid), true);
insert into auth.users (id, is_anonymous) values (gen_random_uuid(), true) returning set_config('t.u5', id::text, true);
update public.profiles set created_at = now() - interval '3 days' where id = current_setting('t.u5')::uuid;
select pg_temp.be(current_setting('t.u2')); select public.report_content('post', current_setting('t.p')::uuid, 'spam');
select pg_temp.be(current_setting('t.u3')); select public.report_content('post', current_setting('t.p')::uuid, 'spam');
select pg_temp.be(current_setting('t.u5')); select public.report_content('post', current_setting('t.p')::uuid, 'spam');
do $$ begin
  assert (select hidden from public.posts where id = current_setting('t.p')::uuid), '3명 신고로 자동 숨김';
  assert pg_temp.alerts() = 1, '열린 신고 묶음에는 운영자 알림 1번';
end $$;
select pg_temp.be(current_setting('t.u4'));
select public.admin_moderate((select min(id) from public.reports where target_id = current_setting('t.p')::uuid), 'dismiss');
do $$ begin
  assert not (select hidden from public.posts where id = current_setting('t.p')::uuid), '기각하면 숨김이 풀려요';
end $$;

-- ── 3. 처리된 뒤 다시 신고하면 접수되고 운영자에게 알린다 ──────────────
select pg_temp.be(current_setting('t.u2')); select public.report_content('post', current_setting('t.p')::uuid, 'abuse', '두 번째');
do $$ begin
  assert (select count(*) from public.reports where target_id = current_setting('t.p')::uuid and status = 'open' and note = '두 번째') = 1, '다시 신고하면 새로 접수돼요';
end $$;
do $$ begin
  assert pg_temp.alerts() = 2, '다시 들어온 신고도 운영자에게 알려요';
end $$;
-- 기각된 신고자 3명이 다시 신고해도 자동으로 숨기지는 않는다
select pg_temp.be(current_setting('t.u3')); select public.report_content('post', current_setting('t.p')::uuid, 'spam');
select pg_temp.be(current_setting('t.u5')); select public.report_content('post', current_setting('t.p')::uuid, 'spam');
do $$ begin
  assert not (select hidden from public.posts where id = current_setting('t.p')::uuid), '기각된 신고자들이 되풀이해 숨길 수 없어요';
end $$;
-- 숨김 → 조치된 신고 → 숨김 해제하면 신고가 기각으로 바뀌어 감점이 풀린다
select pg_temp.be(current_setting('t.u4'));
select public.admin_moderate((select max(id) from public.reports where target_id = current_setting('t.p')::uuid), 'hide');
do $$ begin
  assert (select (e ->> 'n')::int from jsonb_array_elements(private.tier_parts(current_setting('t.u1')::uuid)) e where e ->> 'k' = 'penalty') = 1, '숨김은 감점 1건';
end $$;
-- 운영자가 숨긴 글은 다시 접수하지 않는다. 처리된 신고를 뒤늦게 기각해도 숨김은 그대로
select pg_temp.be(current_setting('t.u2')); select public.report_content('post', current_setting('t.p')::uuid, 'spam');
select pg_temp.be(current_setting('t.u4'));
select public.admin_moderate((select max(id) from public.reports where target_id = current_setting('t.p')::uuid), 'dismiss');
do $$ begin
  assert (select count(*) from public.reports where target_id = current_setting('t.p')::uuid and status = 'open') = 0, '숨긴 글의 재신고는 접수하지 않아요';
  assert (select hidden from public.posts where id = current_setting('t.p')::uuid), '운영자가 숨긴 글은 그대로';
end $$;
select public.admin_moderate((select max(id) from public.reports where target_id = current_setting('t.p')::uuid), 'unhide');
do $$ begin
  assert not (select hidden from public.posts where id = current_setting('t.p')::uuid)
     and (select (e ->> 'n')::int from jsonb_array_elements(private.tier_parts(current_setting('t.u1')::uuid)) e where e ->> 'k' = 'penalty') = 0, '숨김 해제로 감점도 풀려요';
end $$;

-- 숨겨지지 않은 글에 '숨김 해제'를 눌러도(기각과 같은 뜻으로 쓰는 화면) 예전 조치의 감점은 그대로다
insert into public.reports (reporter_id, target_kind, target_id, target_user, reason, status) values
  (current_setting('t.u3')::uuid, 'post', current_setting('t.p')::uuid, current_setting('t.u1')::uuid, 'spam', 'actioned');
select pg_temp.be(current_setting('t.u2')); select public.report_content('post', current_setting('t.p')::uuid, 'spam');
select pg_temp.be(current_setting('t.u4'));
select public.admin_moderate((select max(id) from public.reports where target_id = current_setting('t.p')::uuid), 'unhide');
do $$ begin
  assert (select count(*) from public.reports where target_id = current_setting('t.p')::uuid and status = 'actioned') = 1
     and (select count(*) from public.reports where target_id = current_setting('t.p')::uuid and status = 'open') = 0, '보이는 글의 신고만 닫아요';
end $$;

-- ── 4. 대화의 두 사람이 서로 신고했을 때 ─────────────────────────
insert into public.chat_rooms (kind, user_a, user_b, created_by)
values ('dm', least(current_setting('t.u1')::uuid, current_setting('t.u2')::uuid), greatest(current_setting('t.u1')::uuid, current_setting('t.u2')::uuid), current_setting('t.u1')::uuid)
returning set_config('t.r', id::text, true);
select pg_temp.be(current_setting('t.u1')); select public.report_chat(current_setting('t.r')::uuid, 'abuse', '피해자');
select pg_temp.be(current_setting('t.u2')); select public.report_chat(current_setting('t.r')::uuid, 'abuse', '보복');
select pg_temp.be(current_setting('t.u4'));
select public.admin_moderate((select id from public.reports where target_id = current_setting('t.r')::uuid and note = '보복'), 'dismiss');
do $$ begin
  assert (select status from public.reports where target_id = current_setting('t.r')::uuid and note = '피해자') = 'open', '한쪽을 기각해도 다른 쪽 신고는 열려 있어요';
  assert private.can_read_room(current_setting('t.r')::uuid), '운영자는 남은 신고의 대화를 읽을 수 있어요';
end $$;
select public.admin_moderate((select id from public.reports where target_id = current_setting('t.r')::uuid and note = '피해자'), 'block_user');
do $$ begin
  assert (select status from public.profiles where id = current_setting('t.u2')::uuid) = 'blocked', '신고당한 회원 이용 제한';
  assert (select count(*) from public.reports where target_user = current_setting('t.u1')::uuid and target_kind = 'chat' and status = 'actioned') = 0, '피해자는 감점되지 않아요';
end $$;
update public.profiles set status = 'active' where id = current_setting('t.u2')::uuid;
-- 같은 대화를 다시 신고할 수 있다
select pg_temp.be(current_setting('t.u1')); select public.report_chat(current_setting('t.r')::uuid, 'spam', '다시');
do $$ begin
  assert (select count(*) from public.reports where target_id = current_setting('t.r')::uuid and status = 'open' and note = '다시') = 1, '처리된 대화도 다시 신고돼요';
end $$;

-- ── 5. 운영자는 신고된 글의 파일을 지울 수 있다 (다른 회원은 못 지운다) ────────
insert into storage.objects (bucket_id, name) values
  ('post-media', current_setting('t.u1') || '/moderation-test.jpg'), ('health-photos', current_setting('t.u1') || '/moderation-test.jpg');
do $$ declare n int; begin
  perform pg_temp.be(current_setting('t.u2'));
  set local role authenticated;
  delete from storage.objects where name like '%/moderation-test.jpg';
  get diagnostics n = row_count;
  reset role;
  assert n = 0, '다른 회원은 남의 파일을 못 지워요';
exception when others then
  if sqlerrm like '%직접 지울%' or sqlerrm ilike '%direct deletion%' then null; else raise; end if;
end $$;
do $$ begin
  assert (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'post_media_%_admin'
            and qual like '%post-media%' and qual like '%is_admin%') = 2, '운영자용 정책은 post-media 버킷만';
end $$;
do $$ declare n int; begin
  perform pg_temp.be(current_setting('t.u4'));
  set local role authenticated;
  select count(*) into n from storage.objects where name like '%/moderation-test.jpg';
  reset role;
  assert n = 1, '운영자는 post-media의 파일만 보여요';
end $$;

-- ── 6. 채택한 답변이 지워지면 다시 채택할 수 있다 ──────────────────────
insert into public.posts (author_id, cat, title) values (current_setting('t.u1')::uuid, 'Q&A', '채택 시험 글');
select set_config('t.q', (select id::text from public.posts where title = '채택 시험 글' and author_id = current_setting('t.u1')::uuid), true);
insert into public.comments (post_id, author_id, body) values
  (current_setting('t.q')::uuid, current_setting('t.u5')::uuid, '답변 1'), (current_setting('t.q')::uuid, current_setting('t.u2')::uuid, '답변 2'), (current_setting('t.q')::uuid, current_setting('t.u3')::uuid, '답변 3');
select pg_temp.be(current_setting('t.u1'));
select public.adopt_comment((select id from public.comments where post_id = current_setting('t.q')::uuid and body = '답변 1'));
delete from public.comments where post_id = current_setting('t.q')::uuid and body = '답변 3';
do $$ begin
  assert (select has_adopted from public.posts where id = current_setting('t.q')::uuid), '다른 답변을 지워도 채택은 그대로';
end $$;
delete from auth.users where id = current_setting('t.u5')::uuid;
do $$ begin
  assert (select not has_adopted and comment_count = 1 from public.posts where id = current_setting('t.q')::uuid), '채택한 답변의 작성자가 탈퇴하면 채택이 풀려요';
  perform public.adopt_comment((select id from public.comments where post_id = current_setting('t.q')::uuid and body = '답변 2'));
end $$;

-- ── 7. 운영자 문의 ────────────────────────────────────────────
delete from public.posts where author_id = current_setting('t.u3')::uuid;
delete from public.comments where author_id = current_setting('t.u3')::uuid;
select pg_temp.be(current_setting('t.u3'));
select set_config('t.s', public.open_support()::text, true);
do $$ begin
  assert public.my_account_is_empty(), '문의방만 있고 메시지가 없으면 빈 계정';
  perform public.send_message(current_setting('t.s')::uuid, '문의드려요');
end $$;
do $$ begin
  assert not public.my_account_is_empty(), '문의를 보냈으면 빈 계정이 아니에요';
end $$;
create function pg_temp.answers() returns bigint language sql as $$
  select count(*) from public.notifications where user_id = current_setting('t.u3')::uuid and link = '/inquiry';
$$;
select pg_temp.be(current_setting('t.u4'));
select public.send_message(current_setting('t.s')::uuid, '답변 하나');
select public.send_message(current_setting('t.s')::uuid, '답변 둘');
do $$ begin
  assert pg_temp.answers() = 1, '읽지 않은 알림이 있으면 10분에 한 번';
end $$;
update public.notifications set read_at = now() where user_id = current_setting('t.u3')::uuid;
update public.chat_rooms set a_read_at = now() where id = current_setting('t.s')::uuid;
select public.send_message(current_setting('t.s')::uuid, '답변 셋');
do $$ begin
  assert pg_temp.answers() = 1, '문의 화면을 보고 있으면 알리지 않아요';
end $$;
update public.chat_rooms set a_read_at = now() - interval '3 minutes' where id = current_setting('t.s')::uuid;
select public.send_message(current_setting('t.s')::uuid, '답변 넷');
select public.send_message(current_setting('t.s')::uuid, '답변 다섯');
do $$ begin
  assert pg_temp.answers() = 2, '읽고 나간 뒤에 온 답은 새로 한 번 알려요';
end $$;

rollback;
