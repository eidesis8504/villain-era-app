-- VILLAIN ERA · 금칙어·신고 처리·커뮤니티 바로잡기 (2026-12-27)
-- 20261227000001 다음에 적용한다 (private.repair_log를 쓴다).
-- 추가형 변경이다: 함수 이름과 인자는 그대로이고, 지금 운영 중인 화면은 그대로 동작한다. 두 번 실행해도 결과가 같다.

-- ─────────────────────────────────────────────────────────────
-- 금칙어: 평범한 문장이 걸리지 않게 한다
--   · 붙어 있는 글자는 어디에 있어도 찾는다. 다만 '전염병', '질병신고', '혹시팔' 같은 말은 뺀다
--   · 띄어 쓴 글자('시 팔')는 앞이 띄어져 있거나 기호일 때만 찾는다. 그래서 '혹시 팔', '날씨 발표', '3개 새 기록'은 걸리지 않는다
--   · 세 글자부터는 뒤에 조사가 붙어도 찾는다('개 새끼야', '미친 놈들'). 두 글자는 '이 병 신고', '씨 발아'가 걸리지 않게 뒤에 오는 말도 본다
-- ─────────────────────────────────────────────────────────────
create or replace function private.has_banned(p_text text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with t as (
    select regexp_replace(lower(coalesce(p_text, '')),
      '[전감]염병|[가-힣]병신[고청]|(혹|다|역|즉|잠|동|임|수|몇)시팔|(날|글|솜|맵|말|불|아저)씨[발팔]|개새기[록능준간]',
      '·', 'g') as s
  ), w as (
    select regexp_replace(lower(word), '\s', '', 'g') as word from public.banned_words
  )
  select exists (
    select 1 from t, w
     where w.word <> ''
       and (position(w.word in t.s) > 0
            or t.s ~ ('(^|[^가-힣ㄱ-ㅎㅏ-ㅣa-z0-9])'
                      || (select string_agg(case when c ~ '[][\\^$.|?*+(){}-]' then '\' || c else c end, '\s*' order by o)
                            from regexp_split_to_table(w.word, '') with ordinality x(c, o))
                      || case when char_length(w.word) >= 3 and w.word <> '개새기' then ''
                              else '($|[^가-힣ㄱ-ㅎㅏ-ㅣa-z0-9]|놈|년|새끼|같은|같이|들)' end))
  );
$$;
revoke all on function private.has_banned(text) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- 신고: 처리된 뒤에는 같은 대상을 다시 신고할 수 있다
--   예전에는 (신고자, 대상)마다 평생 1건이라, 다시 신고해도 아무것도 남지 않았다.
--   이제 '열린 신고'만 1건이고, 처리된 신고는 기록(등급 감점 포함)으로 남는다.
-- ─────────────────────────────────────────────────────────────
create unique index if not exists reports_one_open_idx on public.reports (reporter_id, target_kind, target_id) where status = 'open';
create index if not exists reports_reporter_idx on public.reports (reporter_id);
alter table public.reports drop constraint if exists reports_reporter_id_target_kind_target_id_key;

-- 운영자 알림의 중복 방지 값: 열린 신고 묶음마다 하나 (앞의 신고를 처리한 뒤 들어온 신고는 새로 알린다)
create or replace function private.report_alert_key(p_kind text, p_id uuid, p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select 'report:' || p_kind || ':' || p_id || ':' || min(r.id)
    from public.reports r
   where r.target_kind = p_kind and r.target_id = p_id and r.target_user = p_user and r.status = 'open';
$$;

create or replace function public.report_content(p_kind text, p_id uuid, p_reason text, p_note text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  v_user uuid;
  v_hidden boolean := false;
  v_key text;
  n int;
  adm record;
begin
  if me is null or not private.is_member() then
    raise exception '회원만 신고할 수 있어요';
  end if;
  if p_reason is null or p_reason not in ('spam', 'abuse', 'sexual', 'illegal', 'privacy', 'other') then
    raise exception '신고 이유를 골라 주세요';
  end if;
  if p_kind = 'post' then
    select author_id, hidden into v_user, v_hidden from public.posts where id = p_id;
  elsif p_kind = 'comment' then
    select author_id, hidden into v_user, v_hidden from public.comments where id = p_id;
  elsif p_kind = 'user' then
    select id into v_user from public.profiles where id = p_id;
  else
    raise exception '신고 대상을 확인해 주세요';
  end if;
  if v_user is null then
    raise exception '신고할 대상을 찾을 수 없어요';
  end if;
  if v_user = me then
    raise exception '내 글이나 내 계정은 신고할 수 없어요';
  end if;
  -- 운영자가 이미 조치해 숨긴 글·댓글은 다시 접수하지 않는다
  if v_hidden and exists (select 1 from public.reports
                           where target_kind = p_kind and target_id = p_id and status = 'actioned') then
    return;
  end if;

  insert into public.reports (reporter_id, target_kind, target_id, target_user, reason, note)
  values (me, p_kind, p_id, v_user, p_reason, left(coalesce(p_note, ''), 300))
  on conflict (reporter_id, target_kind, target_id) where status = 'open' do nothing;
  if not found then
    return;
  end if;

  if p_kind in ('post', 'comment') then
    -- 같은 글에 대한 신고가 이미 기각된 사람은 자동 숨김 인원에 다시 세지 않는다
    select count(distinct r.reporter_id) into n
      from public.reports r
      join public.profiles pr on pr.id = r.reporter_id
     where r.target_kind = p_kind and r.target_id = p_id and r.status = 'open'
       and pr.created_at <= now() - interval '24 hours'
       and not exists (select 1 from public.reports o
                        where o.reporter_id = r.reporter_id and o.target_kind = p_kind and o.target_id = p_id
                          and o.status = 'dismissed');
    if n >= 3 then
      if p_kind = 'post' then
        update public.posts set hidden = true where id = p_id;
      else
        update public.comments set hidden = true where id = p_id;
      end if;
    end if;
  end if;

  v_key := private.report_alert_key(p_kind, p_id, v_user);
  for adm in select id from public.profiles where role = 'admin' and status = 'active' loop
    perform private.notify(
      adm.id, 'system', '신고 접수',
      case p_kind when 'post' then '게시글' when 'comment' then '댓글' else '회원' end || ' 신고가 들어왔어요',
      '/admin?tab=reports', v_key
    );
  end loop;
end;
$$;

create or replace function public.report_chat(p_room uuid, p_reason text, p_note text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  r public.chat_rooms;
  v_other uuid;
  v_key text;
  adm record;
begin
  if me is null or not private.is_member() then
    raise exception '회원만 신고할 수 있어요';
  end if;
  if p_reason is null or p_reason not in ('spam', 'abuse', 'sexual', 'illegal', 'privacy', 'other') then
    raise exception '신고 이유를 골라 주세요';
  end if;
  select * into r from public.chat_rooms where id = p_room and kind = 'dm' and (user_a = me or user_b = me);
  if not found then
    raise exception '신고할 대화를 찾을 수 없어요';
  end if;
  v_other := case when r.user_a = me then r.user_b else r.user_a end;
  insert into public.reports (reporter_id, target_kind, target_id, target_user, reason, note)
  values (me, 'chat', r.id, v_other, p_reason, left(coalesce(p_note, ''), 300))
  on conflict (reporter_id, target_kind, target_id) where status = 'open' do nothing;
  if not found then
    return;
  end if;
  v_key := private.report_alert_key('chat', r.id, v_other);
  for adm in select id from public.profiles where role = 'admin' and status = 'active' loop
    perform private.notify(adm.id, 'system', '신고 접수', '대화 신고가 들어왔어요', '/admin?tab=reports', v_key);
  end loop;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 운영자 처리
--   · 기각하면 자동으로 숨겨졌던 글·댓글을 다시 보이게 한다
--   · 대화를 서로 신고했을 때는 처리한 쪽(신고당한 사람이 같은 신고)만 닫는다
--   · 숨겨져 있던 글을 숨김 해제하면 앞서 '숨김'으로 처리한 신고도 기각으로 바꾼다 (등급 감점도 풀린다)
-- ─────────────────────────────────────────────────────────────
create or replace function public.admin_moderate(p_report bigint, p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reports;
  v_unhid boolean := false;
begin
  if not private.is_admin() then
    raise exception '운영자만 처리할 수 있어요';
  end if;
  select * into r from public.reports where id = p_report;
  if not found then
    raise exception '신고를 찾을 수 없어요';
  end if;

  if p_action in ('hide', 'unhide') then
    if r.target_kind = 'post' then
      update public.posts set hidden = (p_action = 'hide') where id = r.target_id and hidden <> (p_action = 'hide');
      v_unhid := found and p_action = 'unhide';
    elsif r.target_kind = 'comment' then
      update public.comments set hidden = (p_action = 'hide') where id = r.target_id and hidden <> (p_action = 'hide');
      v_unhid := found and p_action = 'unhide';
    else
      raise exception '회원 신고는 숨길 수 없어요 — 이용 제한을 써 주세요';
    end if;
  elsif p_action = 'delete' then
    if r.target_kind = 'post' then
      delete from public.posts where id = r.target_id;
    elsif r.target_kind = 'comment' then
      delete from public.comments where id = r.target_id;
    else
      raise exception '회원은 삭제할 수 없어요 — 이용 제한을 써 주세요';
    end if;
  elsif p_action = 'block_user' then
    update public.profiles set status = 'blocked' where id = r.target_user and role <> 'admin';
  elsif p_action = 'dismiss' then
    -- 이미 처리된 신고(다른 운영자가 숨긴 경우 등)를 뒤늦게 기각해도 숨김은 풀지 않는다
    if r.status = 'open' and r.target_kind = 'post' then
      update public.posts set hidden = false where id = r.target_id and hidden;
    elsif r.status = 'open' and r.target_kind = 'comment' then
      update public.comments set hidden = false where id = r.target_id and hidden;
    end if;
  else
    raise exception '처리 방법을 확인해 주세요';
  end if;

  update public.reports
     set status = case when p_action in ('dismiss', 'unhide') then 'dismissed' else 'actioned' end
   where target_kind = r.target_kind and target_id = r.target_id and target_user is not distinct from r.target_user
     and (status = 'open' or (v_unhid and status = 'actioned'));
end;
$$;

-- 운영자가 지운 글의 사진·동영상 파일도 지울 수 있게 한다 (post-media 버킷만)
do $$ begin
  if not exists (select 1 from pg_catalog.pg_policies where schemaname = 'storage' and tablename = 'objects'
                   and policyname = 'post_media_select_admin') then
    create policy "post_media_select_admin" on storage.objects for select to authenticated
      using (bucket_id = 'post-media' and (select private.is_admin()));
  end if;
  if not exists (select 1 from pg_catalog.pg_policies where schemaname = 'storage' and tablename = 'objects'
                   and policyname = 'post_media_delete_admin') then
    create policy "post_media_delete_admin" on storage.objects for delete to authenticated
      using (bucket_id = 'post-media' and (select private.is_admin()));
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────
-- Q&A: 채택한 답변이 지워지면(작성자 탈퇴, 운영자 삭제) 다시 채택할 수 있게 한다 (그 밖의 본문은 community_safety와 같다)
-- ─────────────────────────────────────────────────────────────
create or replace function private.on_comment_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.posts;
  v_who text;
  v_badge text;
begin
  if tg_op = 'INSERT' then
    update public.posts set comment_count = comment_count + 1 where id = new.post_id returning * into p;
    if p.author_id <> new.author_id
       and not exists (select 1 from public.blocks b where b.blocker_id = p.author_id and b.blocked_id = new.author_id) then
      select pr.nickname, case when pr.role = 'admin' then '운영자' else pr.badge end
        into v_who, v_badge
        from public.profiles pr where pr.id = new.author_id;
      perform private.notify(
        p.author_id, 'comment',
        case when p.cat = 'Q&A' then '내 질문에 답변이 달렸어요' else '내 글에 댓글이 달렸어요' end,
        coalesce(v_who, '회원') || coalesce(' · ' || v_badge, '') || ' — ' || left(new.body, 40),
        '/community/' || p.id
      );
    end if;
    return new;
  else
    update public.posts
       set comment_count = greatest(0, comment_count - 1),
           has_adopted = has_adopted and not old.adopted
     where id = old.post_id;
    return old;
  end if;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 빈 계정 확인: 주고받은 메시지(1:1 대화·운영자 문의)가 있으면 빈 계정이 아니다
-- ─────────────────────────────────────────────────────────────
create or replace function public.my_account_is_empty()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and not exists (select 1 from public.animals a where a.owner_id = auth.uid())
     and not exists (select 1 from public.posts p where p.author_id = auth.uid())
     and not exists (select 1 from public.comments c where c.author_id = auth.uid())
     and not exists (select 1 from public.todos t where t.owner_id = auth.uid())
     and not exists (select 1 from public.chat_rooms r
                      where (r.user_a = auth.uid() or r.user_b = auth.uid()) and r.last_message_at is not null)
     and not exists (select 1 from public.profiles pr where pr.id = auth.uid() and pr.role = 'admin')
$$;

-- ─────────────────────────────────────────────────────────────
-- 운영자 답변 알림: 10분 안에 이어 보낸 답도, 앞의 알림을 이미 읽었으면 새로 알린다
--   (회원이 지금 문의 화면을 보고 있으면 알리지 않는다. 그 밖의 본문은 chat과 같다)
-- ─────────────────────────────────────────────────────────────
create or replace function public.send_message(p_room uuid, p_body text)
returns public.chat_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  r public.chat_rooms;
  v_body text := btrim(coalesce(p_body, ''));
  v_other uuid;
  v_operator boolean := false;
  v_name text;
  v_slot text := floor(extract(epoch from now()) / 600)::text;
  v_key text;
  m public.chat_messages;
  adm record;
begin
  if me is null or not private.is_member() then
    raise exception '회원만 이용할 수 있어요';
  end if;
  if v_body = '' or char_length(v_body) > 1000 then
    raise exception '메시지는 1자 이상 1000자 이하로 써 주세요';
  end if;
  select * into r from public.chat_rooms where id = p_room for update;
  if not found then
    raise exception '대화를 찾을 수 없어요';
  end if;
  if r.kind = 'dm' then
    if me <> r.user_a and me <> r.user_b then
      raise exception '대화를 찾을 수 없어요';
    end if;
    v_other := case when r.user_a = me then r.user_b else r.user_a end;
    if exists (select 1 from public.blocks
                where (blocker_id = me and blocked_id = v_other) or (blocker_id = v_other and blocked_id = me))
       or not exists (select 1 from public.profiles where id = v_other and status = 'active') then
      raise exception '이 대화에는 메시지를 보낼 수 없어요';
    end if;
  elsif r.user_a <> me then
    if not private.is_admin() then
      raise exception '대화를 찾을 수 없어요';
    end if;
    v_operator := true;
  end if;
  if private.has_banned(v_body) then
    raise exception '사용할 수 없는 표현이 들어 있어요 · 운영정책을 확인해 주세요';
  end if;
  if (select count(*) from public.chat_messages
       where sender_id = me and created_at > now() - interval '1 minute') >= 20 then
    raise exception '메시지를 너무 빠르게 보내고 있어요 · 잠시 후 다시 보내 주세요';
  end if;

  insert into public.chat_messages (room_id, sender_id, body) values (r.id, me, v_body) returning * into m;
  -- 보낸 쪽은 방금 보낸 메시지까지 읽은 것으로 둔다
  update public.chat_rooms
     set last_message_at = m.created_at,
         last_message = left(v_body, 80),
         last_sender = me,
         a_read_at = case when (r.kind = 'dm' and r.user_a = me) or (r.kind = 'support' and not v_operator)
                          then m.created_at else a_read_at end,
         b_read_at = case when (r.kind = 'dm' and r.user_b = me) or (r.kind = 'support' and v_operator)
                          then m.created_at else b_read_at end
   where id = r.id;

  -- 알림: 같은 방은 10분에 한 번, 메시지 내용은 넣지 않는다
  select coalesce(nickname, '사육자') into v_name from public.profiles where id = me;
  if r.kind = 'dm' then
    perform private.notify(v_other, 'chat', v_name || '님의 메시지', '새 메시지가 왔어요', '/chat/' || r.id,
                           'chat:' || r.id || ':' || v_slot);
  elsif v_operator then
    v_key := 'inquiry:' || r.id || ':' || v_slot;
    -- 이 10분 안의 알림을 모두 읽었고 지금은 문의 화면을 보고 있지 않으면 새 알림으로 보낸다
    if r.a_read_at < now() - interval '1 minute'
       and exists (select 1 from public.notifications n where n.user_id = r.user_a and n.dedupe_key = v_key)
       and not exists (select 1 from public.notifications n
                        where n.user_id = r.user_a and n.read_at is null
                          and (n.dedupe_key = v_key or starts_with(n.dedupe_key, v_key || ':'))) then
      v_key := v_key || ':' || m.id;
    end if;
    perform private.notify(r.user_a, 'chat', '운영자가 답했어요', '문의에 답변이 왔어요', '/inquiry', v_key);
  else
    for adm in select id from public.profiles where role = 'admin' and status = 'active' and id <> me loop
      perform private.notify(adm.id, 'chat', '문의가 왔어요', v_name || '님이 문의를 남겼어요', '/admin/inquiry/' || r.id,
                             'inquiry-in:' || r.id || ':' || v_slot);
    end loop;
  end if;
  return m;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 이미 저장된 자료 바로잡기 (고치기 전 값은 private.repair_log에 남는다)
-- ─────────────────────────────────────────────────────────────

-- 1) 채택한 답변이 없는데 '채택 완료'로 남은 글
with bad as (
  select p.id from public.posts p
   where p.has_adopted and not exists (select 1 from public.comments c where c.post_id = p.id and c.adopted)
), logged as (
  insert into private.repair_log (what, row_id, before) select 'posts.has_adopted', id, '{"has_adopted": true}' from bad
)
update public.posts p set has_adopted = false from bad where p.id = bad.id;

-- 2) 신고를 모두 기각했는데 숨겨진 채로 남은 글·댓글
with bad as (
  select p.id from public.posts p
   where p.hidden and exists (select 1 from public.reports r where r.target_kind = 'post' and r.target_id = p.id)
     and not exists (select 1 from public.reports r where r.target_kind = 'post' and r.target_id = p.id and r.status <> 'dismissed')
), logged as (
  insert into private.repair_log (what, row_id, before) select 'posts.hidden', id, '{"hidden": true}' from bad
)
update public.posts p set hidden = false from bad where p.id = bad.id;
with bad as (
  select c.id from public.comments c
   where c.hidden and exists (select 1 from public.reports r where r.target_kind = 'comment' and r.target_id = c.id)
     and not exists (select 1 from public.reports r where r.target_kind = 'comment' and r.target_id = c.id and r.status <> 'dismissed')
), logged as (
  insert into private.repair_log (what, row_id, before) select 'comments.hidden', id, '{"hidden": true}' from bad
)
update public.comments c set hidden = false from bad where c.id = bad.id;

revoke all on function private.report_alert_key(text, uuid, uuid), private.on_comment_change() from public, anon, authenticated;
