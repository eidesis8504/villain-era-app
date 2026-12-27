-- VILLAIN ERA · 분양 이전·혈통·하루 점검·기록 알림 바로잡기 (2026-12-27)
-- 20261227000001 다음에 적용한다 (private.repair_log를 쓴다).
-- 추가형 변경이다: 함수 이름과 인자는 그대로이고, 지금 운영 중인 화면은 그대로 동작한다. 두 번 실행해도 결과가 같다.

-- ─────────────────────────────────────────────────────────────
-- 체중 감소 알림: 분양 이전으로 복사한 옛 기록에는 알리지 않는다
-- ─────────────────────────────────────────────────────────────
create or replace function private.on_weight_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  prev record;
  a public.animals;
  diff numeric;
begin
  if coalesce(current_setting('ve.bulk_copy', true), '') = 'on' then
    return new;
  end if;
  select measured_on, grams into prev
    from public.weights
   where animal_id = new.animal_id and measured_on < new.measured_on
   order by measured_on desc
   limit 1;
  if not found then
    return new;
  end if;
  diff := round(new.grams - prev.grams, 1);
  if diff < 0 then
    select * into a from public.animals where id = new.animal_id;
    perform private.notify(
      new.owner_id, 'weight',
      coalesce(nullif(a.name, ''), a.code) || ' 체중이 줄었어요',
      '직전 측정 대비 −' || to_char(abs(diff), 'FM999990.0') || ' g',
      '/animals/' || new.animal_id || '/weight'
    );
  end if;
  return new;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 연속 거부 알림: 화면과 같은 순서(날짜, 같은 날은 기록 순서)로 세고, 기록을 '거부'로 고칠 때도 확인한다
-- ─────────────────────────────────────────────────────────────
create or replace function private.on_feeding_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  last_ate record;
  streak int;
  a public.animals;
begin
  if new.result <> 'refused' or coalesce(current_setting('ve.bulk_copy', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.result = old.result and new.fed_on = old.fed_on then
    return new;
  end if;
  select fed_on, id into last_ate
    from public.feedings
   where animal_id = new.animal_id and result in ('ate', 'partial')
   order by fed_on desc, id desc
   limit 1;
  select count(*) into streak
    from public.feedings
   where animal_id = new.animal_id and result = 'refused'
     and (last_ate.fed_on is null or (fed_on, id) > (last_ate.fed_on, last_ate.id));
  if streak >= 3 then
    select * into a from public.animals where id = new.animal_id;
    perform private.notify(
      new.owner_id, 'feeding',
      coalesce(nullif(a.name, ''), a.code) || ' 연속 ' || streak || '회 거부',
      '체중과 건강 상태를 함께 확인해 보세요',
      '/animals/' || new.animal_id,
      'feed-refuse:' || new.animal_id || ':' || coalesce(last_ate.fed_on::text, 'none') || ':' || streak
    );
  end if;
  return new;
end;
$$;

create or replace trigger feedings_after_update
  after update of result, fed_on on public.feedings
  for each row execute function private.on_feeding_insert();

-- ─────────────────────────────────────────────────────────────
-- 부화 기록: 같은 차수에서 다시 폐사를 적으면 앞의 사유와 날짜를 남기고 이어 적는다
--   예) '곰팡이(26.11.10) / 함몰' (100자를 넘으면 앞쪽을 줄인다)
-- ─────────────────────────────────────────────────────────────
create or replace function public.record_hatch(
  p_clutch uuid,
  p_hatched int,
  p_dead int,
  p_date date,
  p_note text default ''
)
returns setof public.animals
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.clutches;
  dam public.animals;
  inc int;
  ids uuid[] := '{}';
  nid uuid;
  v_note text := btrim(coalesce(p_note, ''));
begin
  if not private.is_member() then
    raise exception '회원만 이용할 수 있어요';
  end if;
  select * into c from public.clutches where id = p_clutch and owner_id = auth.uid() for update;
  if not found then
    raise exception '산란 기록을 찾을 수 없어요';
  end if;
  inc := c.fertile - c.dead - (select count(*) from public.animals where clutch_id = c.id);
  if coalesce(p_hatched, 0) < 0 or coalesce(p_dead, 0) < 0 or coalesce(p_hatched, 0) + coalesce(p_dead, 0) = 0 then
    raise exception '부화 또는 폐사 수를 입력해 주세요';
  end if;
  if p_hatched + p_dead > inc then
    raise exception '인큐 중인 알보다 많아요';
  end if;
  if p_date is null or p_date < c.laid_on then
    raise exception '날짜를 확인해 주세요';
  end if;

  select * into dam from public.animals where id = c.dam_id;
  for i in 1 .. p_hatched loop
    insert into public.animals (owner_id, code, species, sex, morph, hatch_date, status, sire_id, dam_id, clutch_id)
    values (c.owner_id, private.gen_animal_code(c.owner_id), dam.species, 'U', '미정', p_date, 'keeping', c.sire_id, c.dam_id, c.id)
    returning id into nid;
    ids := ids || nid;
  end loop;

  if p_dead > 0 then
    if c.dead > 0 and c.dead_on is not null then
      v_note := coalesce(nullif(c.dead_note, ''), '사유 없음') || '(' || to_char(c.dead_on, 'YY.MM.DD') || ') / '
                || coalesce(nullif(v_note, ''), '사유 없음');
      if char_length(v_note) > 100 then
        v_note := '…' || right(v_note, 99);
      end if;
    end if;
    update public.clutches
       set dead = dead + p_dead, dead_on = p_date,
           dead_note = coalesce(nullif(v_note, ''), dead_note)
     where id = c.id;
  end if;

  if p_hatched > 0 then
    perform private.notify(
      c.owner_id, 'hatch',
      c.seq || '차 부화 · ' || p_hatched || '마리 자동 등록',
      (select string_agg(code, ', ' order by code) from public.animals where id = any (ids)),
      '/clutch/' || c.dam_id
    );
  end if;

  return query select * from public.animals where id = any (ids) order by code;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 분양 이전
-- ─────────────────────────────────────────────────────────────

-- p_id의 조상에 p_anc가 있는지 (본인 포함). 부모를 이어 붙일 때 고리가 생기지 않게 확인한다
create or replace function private.descends_from(p_id uuid, p_anc uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  with recursive up as (
    select p_id as id
    union
    select x.pid from up join public.animals a on a.id = up.id
      cross join lateral (values (a.sire_id), (a.dam_id)) x(pid)
     where x.pid is not null
  )
  select exists (select 1 from up where id = p_anc);
$$;

-- 비어 있는 부모 칸만 채운다
create or replace function private.fill_parents(p_id uuid, p_sire uuid, p_dam uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_sire is not null and not private.descends_from(p_sire, p_id) then
    update public.animals set sire_id = p_sire where id = p_id and sire_id is null;
  end if;
  if p_dam is not null and not private.descends_from(p_dam, p_id) then
    update public.animals set dam_id = p_dam where id = p_id and dam_id is null;
  end if;
end;
$$;

-- 스냅샷의 조상 노드를 받는 사람 계정에 '외부' 개체로 만든다 (같은 개체가 있으면 재사용)
--   예전에 새 ID로 받은 개체(origin.original_code)를 먼저 찾고, 이미 있는 외부 개체는 비어 있던 부모를 채운다
create or replace function private.ensure_external(p_owner uuid, p_node jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  existing public.animals;
  sire uuid;
  dam uuid;
  nid uuid;
begin
  if p_node is null or jsonb_typeof(p_node) <> 'object' then
    return null;
  end if;
  select * into existing from public.animals
   where owner_id = p_owner and (code = p_node ->> 'code' or origin ->> 'original_code' = p_node ->> 'code')
   order by coalesce(origin ->> 'original_code' = p_node ->> 'code', false) desc, created_at
   limit 1;
  if existing.id is not null then
    if existing.status = 'external' then
      if existing.sire_id is null then
        sire := private.ensure_external(p_owner, p_node -> 'sire');
      end if;
      if existing.dam_id is null then
        dam := private.ensure_external(p_owner, p_node -> 'dam');
      end if;
      perform private.fill_parents(existing.id, sire, dam);
    end if;
    return existing.id;
  end if;
  sire := private.ensure_external(p_owner, p_node -> 'sire');
  dam := private.ensure_external(p_owner, p_node -> 'dam');
  insert into public.animals (owner_id, code, species, name, sex, morph, hatch_date, status, sire_id, dam_id)
  values (
    p_owner, p_node ->> 'code', coalesce(p_node ->> 'species', '크레스티드게코'), coalesce(p_node ->> 'name', ''),
    coalesce(p_node ->> 'sex', 'U'), coalesce(p_node ->> 'morph', ''), (p_node ->> 'hatch_date')::date,
    'external', sire, dam
  )
  returning id into nid;
  return nid;
end;
$$;

-- 새 코드를 만들면 같은 개체의 받지 않은 옛 코드는 취소한다 (그 밖의 본문은 feedings와 같다)
create or replace function public.create_transfer(
  p_animal uuid,
  p_weights boolean,
  p_lineage boolean,
  p_clutches boolean,
  p_label text default ''
)
returns public.transfers
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.animals;
  t public.transfers;
  snap jsonb;
  c text;
  csum jsonb;
begin
  if not private.is_member() then
    raise exception '회원만 이용할 수 있어요';
  end if;
  select * into a from public.animals where id = p_animal and owner_id = auth.uid() for update;
  if not found then
    raise exception '개체를 찾을 수 없어요';
  end if;
  if a.status <> 'keeping' then
    raise exception '사육 중인 개체만 분양 이전할 수 있어요';
  end if;
  update public.transfers set canceled_at = now()
   where owner_id = a.owner_id and animal_id = a.id and claimed_at is null and canceled_at is null;

  if p_clutches then
    select jsonb_build_object(
             'n', count(*), 'eggs', coalesce(sum(eggs), 0), 'fert', coalesce(sum(fertile), 0),
             'dead', coalesce(sum(dead), 0),
             'hatched', (select count(*) from public.animals k where k.clutch_id in
                          (select id from public.clutches where dam_id = a.id or sire_id = a.id)))
      into csum
      from public.clutches where dam_id = a.id or sire_id = a.id;
    if (csum ->> 'n')::int = 0 then
      csum := null;
    end if;
  end if;

  snap := jsonb_build_object(
    'animal', jsonb_build_object('code', a.code, 'species', a.species, 'name', a.name, 'sex', a.sex,
                                 'morph', a.morph, 'hatch_date', a.hatch_date),
    'from', (select nickname from public.profiles where id = a.owner_id),
    'sire', case when p_lineage then private.animal_node(a.sire_id, 1) end,
    'dam', case when p_lineage then private.animal_node(a.dam_id, 1) end,
    'weights', case when p_weights then coalesce(
                 (select jsonb_agg(jsonb_build_object('d', measured_on, 'g', grams) order by measured_on)
                    from public.weights where animal_id = a.id), '[]'::jsonb) else '[]'::jsonb end,
    'feedings', case when p_weights then coalesce(
                 (select jsonb_agg(jsonb_build_object('d', fed_on, 'r', result, 'f', food, 'a', amount) order by fed_on, id)
                    from public.feedings where animal_id = a.id), '[]'::jsonb) else '[]'::jsonb end,
    'clutches', csum
  );

  loop
    c := private.random_code(8);
    exit when not exists (select 1 from public.transfers where code = c);
  end loop;

  insert into public.transfers (owner_id, animal_id, code, recipient_label, include_weights, include_lineage, include_clutches, snapshot)
  values (a.owner_id, a.id, c, left(btrim(coalesce(p_label, '')), 30), p_weights, p_lineage, p_clutches, snap)
  returning * into t;

  update public.animals set status = 'sold' where id = a.id;
  return t;
end;
$$;

-- 분양 상태를 벗어나면(다시 사육·폐사 등) 아직 받지 않은 코드는 취소한다
create or replace function private.on_animal_unsold()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.transfers set canceled_at = now()
   where owner_id = new.owner_id and animal_id = new.id and claimed_at is null and canceled_at is null;
  return new;
end;
$$;

create or replace trigger animals_after_unsold
  after update of status on public.animals
  for each row when (old.status = 'sold' and new.status <> 'sold')
  execute function private.on_animal_unsold();

-- 미리 보기: 이미 내가 받은 코드면 받은 개체도 알려 준다 (my_animal_id, 그 밖은 그대로)
create or replace function public.preview_transfer(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.transfers;
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if not private.is_member() then
    raise exception '회원만 이용할 수 있어요';
  end if;
  select * into t from public.transfers where code = v_code;
  if not found then
    raise exception '분양 코드를 찾을 수 없어요';
  end if;
  return jsonb_build_object(
    'code', t.code,
    'animal', t.snapshot -> 'animal',
    'from', t.snapshot ->> 'from',
    'weights', jsonb_array_length(coalesce(t.snapshot -> 'weights', '[]'::jsonb)),
    'lineage', t.include_lineage,
    'clutches', t.snapshot -> 'clutches',
    'mine', t.owner_id = auth.uid(),
    'state', case
      when t.canceled_at is not null then 'canceled'
      when t.claimed_at is not null then 'claimed'
      when t.expires_at < now() then 'expired'
      else 'open' end,
    'expires_at', t.expires_at,
    'my_animal_id', (select a.id from public.animals a
                      where a.id = t.claimed_animal_id and t.claimed_by = auth.uid() and a.owner_id = auth.uid())
  );
end;
$$;

-- 받기. feedings와 다른 점:
--   · 같은 ID의 개체가 '외부'로 있거나, 내가 분양했던 개체가 돌아온 것이면 새로 만들지 않고 그 개체를 이어 쓴다
--   · 이미 내가 받은 코드면 받은 개체를 그대로 돌려준다 (응답을 받지 못해 다시 누른 경우)
--   · 복사한 체중으로는 알리지 않고, 받은 날짜는 받는 사람의 시간대로 적는다
create or replace function public.claim_transfer(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  t public.transfers;
  s jsonb;
  new_code text;
  sire uuid;
  dam uuid;
  nid uuid;
  same public.animals;
  v_origin jsonb;
  items text[] := '{}';
begin
  if not private.is_member() then
    raise exception '회원만 이용할 수 있어요';
  end if;
  select * into t from public.transfers where code = v_code for update;
  if not found then
    raise exception '분양 코드를 찾을 수 없어요';
  end if;
  if t.owner_id = me then
    raise exception '내가 만든 분양 코드는 받을 수 없어요';
  end if;
  if t.canceled_at is not null then
    raise exception '취소된 분양 코드예요';
  end if;
  if t.claimed_at is not null then
    if t.claimed_by = me and exists (select 1 from public.animals where id = t.claimed_animal_id and owner_id = me) then
      return t.claimed_animal_id;
    end if;
    raise exception '이미 사용된 분양 코드예요';
  end if;
  if t.expires_at < now() then
    raise exception '만료된 분양 코드예요';
  end if;

  s := t.snapshot;
  if t.include_lineage then
    sire := private.ensure_external(me, s -> 'sire');
    dam := private.ensure_external(me, s -> 'dam');
    items := items || '혈통 정보'::text;
  end if;

  new_code := s -> 'animal' ->> 'code';
  select * into same from public.animals a
   where a.owner_id = me and a.code = new_code and a.species = coalesce(s -> 'animal' ->> 'species', '크레스티드게코')
     and (a.status = 'external'
          or (a.status = 'sold' and exists (select 1 from public.transfers x
                                             where x.owner_id = me and x.animal_id = a.id and x.claimed_at is not null)))
     for update;
  if same.id is null and exists (select 1 from public.animals where owner_id = me and code = new_code) then
    new_code := private.gen_animal_code(me);
  end if;
  if t.include_weights then
    items := items || (case when jsonb_array_length(coalesce(s -> 'feedings', '[]'::jsonb)) > 0
                            then '체중·급여 기록' else '체중 기록' end)::text;
  end if;
  if t.include_clutches and s -> 'clutches' is not null and jsonb_typeof(s -> 'clutches') = 'object' then
    items := items || '산란 기록'::text;
  end if;
  v_origin := jsonb_build_object(
    'from', s ->> 'from', 'transfer_code', t.code,
    'received_on', private.local_today((select tz from public.profiles where id = me)),
    'original_code', s -> 'animal' ->> 'code',
    'items', coalesce(array_to_string(items, ', '), ''),
    'clutches', case when t.include_clutches then s -> 'clutches' end
  );

  if same.id is not null then
    nid := same.id;
    update public.animals
       set status = 'keeping',
           name = coalesce(nullif(s -> 'animal' ->> 'name', ''), name),
           sex = coalesce(nullif(s -> 'animal' ->> 'sex', 'U'), sex),
           morph = coalesce(nullif(s -> 'animal' ->> 'morph', ''), morph),
           hatch_date = coalesce((s -> 'animal' ->> 'hatch_date')::date, hatch_date),
           -- 돌아온 개체가 예전에도 분양받은 개체였으면 그 기록을 함께 남긴다
           origin = v_origin || case when same.origin is not null then jsonb_build_object('previous', same.origin) else '{}'::jsonb end
     where id = nid;
    perform private.fill_parents(nid, sire, dam);
  else
    insert into public.animals (owner_id, code, species, name, sex, morph, hatch_date, status, sire_id, dam_id, origin)
    values (
      me, new_code, coalesce(s -> 'animal' ->> 'species', '크레스티드게코'), coalesce(s -> 'animal' ->> 'name', ''),
      coalesce(s -> 'animal' ->> 'sex', 'U'), coalesce(s -> 'animal' ->> 'morph', ''),
      (s -> 'animal' ->> 'hatch_date')::date, 'keeping', sire, dam, v_origin
    )
    returning id into nid;
  end if;

  if t.include_weights then
    -- 복사한 기록으로는 체중·거부 알림을 만들지 않는다
    perform set_config('ve.bulk_copy', 'on', true);
    insert into public.weights (owner_id, animal_id, measured_on, grams)
    select me, nid, (w ->> 'd')::date, (w ->> 'g')::numeric
      from jsonb_array_elements(coalesce(s -> 'weights', '[]'::jsonb)) w
    on conflict do nothing;
    -- 돌아온 개체는 내가 적었던 급여 기록이 스냅샷에도 들어 있다: 같은 기록은 이미 있는 수만큼 건너뛴다
    insert into public.feedings (owner_id, animal_id, fed_on, result, food, amount)
    select me, nid, x.d, x.r, x.f, x.a
      from (select (e ->> 'd')::date as d, e ->> 'r' as r, coalesce(e ->> 'f', '') as f, coalesce(e ->> 'a', '') as a, o,
                   row_number() over (partition by e ->> 'd', e ->> 'r', coalesce(e ->> 'f', ''), coalesce(e ->> 'a', '') order by o) as rn
              from jsonb_array_elements(coalesce(s -> 'feedings', '[]'::jsonb)) with ordinality y(e, o)) x
     where x.rn > (select count(*) from public.feedings f
                    where f.animal_id = nid and f.fed_on = x.d and f.result = x.r and f.food = x.f and f.amount = x.a)
     order by x.o;
    perform set_config('ve.bulk_copy', 'off', true);
  end if;

  update public.transfers set claimed_by = me, claimed_at = now(), claimed_animal_id = nid where id = t.id;

  perform private.notify(
    t.owner_id, 'transfer', '분양 개체 인수 완료',
    coalesce((select nickname from public.profiles where id = me), '회원') || '님이 '
      || coalesce(nullif(s -> 'animal' ->> 'name', ''), s -> 'animal' ->> 'code') || '을(를) 받았어요',
    case when t.animal_id is not null then '/animals/' || t.animal_id end
  );
  return nid;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 분양 글의 개체 사진: 개체 사진을 바꾸거나 개체를 지우면 이미 올린 분양 카드도 따라 바꾼다
-- ─────────────────────────────────────────────────────────────
create or replace function private.sync_adopt_photo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_animal uuid := old.id;
  v_owner uuid := old.owner_id;
  v_path text := case when tg_op = 'UPDATE' then new.photo_path end;
begin
  update public.posts p
     set attach = jsonb_set(p.attach, '{animal,photo_path}', coalesce(to_jsonb(v_path), 'null'::jsonb))
   where p.author_id = v_owner and p.attach ->> 'kind' = 'adopt' and jsonb_typeof(p.attach -> 'animal') = 'object'
     and p.attach ->> 'resume' in (select sh.token from public.animal_shares sh where sh.animal_id = v_animal);
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create or replace trigger animals_sync_adopt_photo
  after update of photo_path on public.animals
  for each row when (old.photo_path is distinct from new.photo_path)
  execute function private.sync_adopt_photo();
-- 지우기 전에 해야 이력서 토큰(animal_shares)이 아직 남아 있다
create or replace trigger animals_clear_adopt_photo
  before delete on public.animals
  for each row when (old.photo_path is not null)
  execute function private.sync_adopt_photo();

-- ─────────────────────────────────────────────────────────────
-- 하루 점검 (daily_jobs와 다른 점)
--   ① 급여 기록이 없으면 등록일을 사용자 시간대로 센다
--   ② ④ 사육 중인 개체만 알린다 (폐사·분양한 개체 제외)
--   ② 재진일을 바꾸면 새 날짜에 다시 알린다
-- ─────────────────────────────────────────────────────────────
create or replace function private.run_daily()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  t date;
  d int;
begin
  -- ① 급여 공백: 마지막 급여(없으면 개체 등록일) 후 주기의 2배를 넘김
  --    key_day는 중복 방지용: 이미 보낸 알림을 다시 보내지 않도록 예전과 같은 값을 쓴다
  for r in
    select a.id, a.owner_id, a.code, a.name, a.feed_every_days, p.tz,
           coalesce(f.last, private.to_local_date(a.created_at, p.tz)) as anchor,
           coalesce(f.last, a.created_at::date) as key_day
      from public.animals a
      join public.profiles p on p.id = a.owner_id and p.status = 'active'
      cross join lateral (select max(x.fed_on) as last from public.feedings x where x.animal_id = a.id) f
     where a.status = 'keeping' and a.feed_every_days is not null
  loop
    t := private.local_today(r.tz);
    if t - r.anchor > r.feed_every_days * 2 then
      perform private.notify(
        r.owner_id, 'feeding',
        coalesce(nullif(r.name, ''), r.code) || ' 급여 기록이 ' || (t - r.anchor) || '일째 없어요',
        '급여 주기 ' || r.feed_every_days || '일 · 먹었다면 기록해 주세요',
        '/animals/' || r.id,
        'feed-gap:' || r.id || ':' || r.key_day
      );
    end if;
  end loop;

  -- ② 재진 하루 전
  for r in
    select v.id, v.owner_id, v.animal_id, v.clinic, v.next_visit, a.code, a.name, p.tz
      from public.vet_visits v
      join public.animals a on a.id = v.animal_id and a.status = 'keeping'
      join public.profiles p on p.id = v.owner_id and p.status = 'active'
     where v.next_visit between current_date - 1 and current_date + 2
  loop
    if r.next_visit - private.local_today(r.tz) = 1 then
      perform private.notify(
        r.owner_id, 'health',
        '내일 ' || coalesce(nullif(r.name, ''), r.code) || ' 재진이에요',
        coalesce(nullif(r.clinic, ''), '병원'),
        '/animals/' || r.animal_id || '/health',
        'vet-next:' || r.id || ':' || r.next_visit
      );
    end if;
  end loop;

  -- ③ 부화 예정 D-7 · 당일 (인큐 중인 알이 남은 차수만)
  for r in
    select c.id, c.owner_id, c.dam_id, c.seq, c.expected_from, c.fertile, c.dead, a.code, a.name, p.tz,
           (select count(*) from public.animals k where k.clutch_id = c.id) as hatched
      from public.clutches c
      join public.animals a on a.id = c.dam_id
      join public.profiles p on p.id = c.owner_id and p.status = 'active'
     where c.expected_from between current_date - 1 and current_date + 8
  loop
    if r.fertile - r.dead - r.hatched > 0 then
      d := r.expected_from - private.local_today(r.tz);
      if d = 7 then
        perform private.notify(
          r.owner_id, 'hatch',
          coalesce(nullif(r.name, ''), r.code) || ' ' || r.seq || '차 부화 예정 D-7',
          '부화 준비물을 확인해 주세요', '/clutch/' || r.dam_id, 'hatch-due:' || r.id || ':D7'
        );
      elsif d = 0 then
        perform private.notify(
          r.owner_id, 'hatch',
          coalesce(nullif(r.name, ''), r.code) || ' ' || r.seq || '차 부화 예정일이에요',
          '부화하면 부화 기록을 남겨 주세요', '/clutch/' || r.dam_id, 'hatch-due:' || r.id || ':D0'
        );
      end if;
    end if;
  end loop;

  -- ④ 산란 예정 D-3 (그라비드 확인 이후 아직 산란 기록이 없을 때)
  for r in
    select b.female_id, b.owner_id, b.gravid_on, b.lay_expected_on, a.code, a.name, p.tz
      from public.breeders b
      join public.animals a on a.id = b.female_id and a.status = 'keeping'
      join public.profiles p on p.id = b.owner_id and p.status = 'active'
     where b.gravid_on is not null
       and b.lay_expected_on between current_date - 1 and current_date + 4
       and not exists (select 1 from public.clutches c where c.dam_id = b.female_id and c.laid_on >= b.gravid_on)
  loop
    if r.lay_expected_on - private.local_today(r.tz) = 3 then
      perform private.notify(
        r.owner_id, 'hatch',
        coalesce(nullif(r.name, ''), r.code) || ' 산란 예정 D-3',
        '산란통을 준비해 주세요', '/clutch/' || r.female_id,
        'lay-due:' || r.female_id || ':' || r.lay_expected_on
      );
    end if;
  end loop;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 분양 이력서: 체중 전체 횟수와 첫 측정값을 더한다 (목록은 최근 200회 그대로, 그 밖의 본문은 tier와 같다)
-- ─────────────────────────────────────────────────────────────
create or replace function public.get_resume(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_token text := upper(regexp_replace(coalesce(p_token, ''), '[^A-Za-z0-9]', '', 'g'));
  sh public.animal_shares;
  a public.animals;
  p public.profiles;
begin
  select * into sh from public.animal_shares where token = v_token and revoked_at is null;
  if not found then
    return null;
  end if;
  select * into a from public.animals where id = sh.animal_id;
  select * into p from public.profiles where id = sh.owner_id;
  if a.id is null or p.id is null or p.status <> 'active' then
    return null;
  end if;
  return jsonb_build_object(
    'animal', jsonb_build_object('code', a.code, 'species', a.species, 'name', a.name, 'sex', a.sex, 'morph', a.morph,
                                 'hatch_date', a.hatch_date, 'photo_path', a.photo_path, 'status', a.status),
    'owner', jsonb_build_object('nickname', p.nickname,
                                'badge', case when p.role = 'admin' then '운영자' else p.badge end,
                                'since', (p.created_at at time zone 'Asia/Seoul')::date,
                                'hz', p.hz),
    'weights', coalesce(
      (select jsonb_agg(jsonb_build_object('d', w.measured_on, 'g', w.grams) order by w.measured_on)
         from (select measured_on, grams from public.weights where animal_id = a.id order by measured_on desc limit 200) w),
      '[]'::jsonb),
    'weight_count', (select count(*) from public.weights where animal_id = a.id),
    'weight_first', (select jsonb_build_object('d', w.measured_on, 'g', w.grams)
                       from public.weights w where w.animal_id = a.id order by w.measured_on limit 1),
    'feedings', coalesce(
      (select jsonb_agg(jsonb_build_object('d', f.fed_on, 'r', f.result, 'f', f.food) order by f.fed_on, f.id)
         from (select id, fed_on, result, food from public.feedings
                where animal_id = a.id and fed_on > current_date - 90 order by fed_on desc, id desc limit 200) f),
      '[]'::jsonb),
    'sire', (select jsonb_build_object('code', x.code, 'name', x.name, 'morph', x.morph, 'species', x.species)
               from public.animals x where x.id = a.sire_id),
    'dam', (select jsonb_build_object('code', x.code, 'name', x.name, 'morph', x.morph, 'species', x.species)
              from public.animals x where x.id = a.dam_id),
    'shared_at', sh.created_at
  );
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 이미 저장된 자료 바로잡기 (고치기 전 값은 private.repair_log에 남는다)
-- ─────────────────────────────────────────────────────────────

-- 1) 분양 상태가 아닌 개체의 살아 있는 코드, 같은 개체의 더 오래된 코드 → 취소
with bad as (
  select t.id from public.transfers t join public.animals a on a.id = t.animal_id
   where t.claimed_at is null and t.canceled_at is null and t.expires_at > now()
     and (a.status <> 'sold'
          or exists (select 1 from public.transfers n where n.animal_id = t.animal_id and n.canceled_at is null
                        and (n.created_at, n.id) > (t.created_at, t.id)))
), logged as (
  insert into private.repair_log (what, row_id, before)
  select 'transfers.canceled_at', id, jsonb_build_object('canceled_at', null) from bad
)
update public.transfers t set canceled_at = now() from bad where t.id = bad.id;

-- 2) 받은 날짜: 받은 시각을 받은 사람 시간대로 바꾼 날짜
with bad as (
  select a.id, a.origin, private.to_local_date(t.claimed_at, p.tz) as day
    from public.transfers t
    join public.animals a on a.id = t.claimed_animal_id and a.owner_id = t.claimed_by and a.origin ->> 'transfer_code' = t.code
    join public.profiles p on p.id = a.owner_id
   where a.origin ->> 'received_on' is distinct from private.to_local_date(t.claimed_at, p.tz)::text
), logged as (
  insert into private.repair_log (what, row_id, before)
  select 'animals.origin', id, jsonb_build_object('received_on', origin -> 'received_on') from bad
)
update public.animals a set origin = jsonb_set(a.origin, '{received_on}', to_jsonb(bad.day::text)) from bad where a.id = bad.id;

-- 3) 외부 조상과 따로 등록된 같은 개체: 자식과 산란 기록을 실제 개체로 잇고, 비어 있는 부모를 채운다.
--    외부 개체 자체는 지우지 않는다
do $$
declare
  r record;
  k record;
begin
  for r in
    select e.id as ext, n.id as real_id
      from public.animals e
      join lateral (select x.* from public.animals x
                     where x.owner_id = e.owner_id and x.id <> e.id and x.species = e.species
                       and x.code <> e.code and x.origin ->> 'original_code' = e.code
                     order by (x.status = 'keeping') desc, x.created_at desc limit 1) n on true
     where e.status = 'external'
  loop
    for k in
      select a.id, a.sire_id, a.dam_id from public.animals a
       where (a.sire_id = r.ext or a.dam_id = r.ext) and a.id <> r.real_id and not private.descends_from(r.real_id, a.id)
    loop
      insert into private.repair_log (what, row_id, before)
      values ('animals.parents', k.id, jsonb_build_object('sire_id', k.sire_id, 'dam_id', k.dam_id));
      update public.animals
         set sire_id = case when sire_id = r.ext then r.real_id else sire_id end,
             dam_id = case when dam_id = r.ext then r.real_id else dam_id end
       where id = k.id;
    end loop;
    insert into private.repair_log (what, row_id, before)
    select 'clutches.sire_id', c.id, jsonb_build_object('sire_id', c.sire_id) from public.clutches c where c.sire_id = r.ext;
    update public.clutches set sire_id = r.real_id where sire_id = r.ext;
  end loop;
  -- 부모는 위에서 모두 이은 뒤에 채운다 (먼저 채우면 아직 잇지 않은 외부 조상을 부모로 적는다)
  for r in
    select e.sire_id, e.dam_id, n.id as real_id, n.sire_id as n_sire, n.dam_id as n_dam
      from public.animals e
      join lateral (select x.* from public.animals x
                     where x.owner_id = e.owner_id and x.id <> e.id and x.species = e.species
                       and x.code <> e.code and x.origin ->> 'original_code' = e.code
                     order by (x.status = 'keeping') desc, x.created_at desc limit 1) n on true
     where e.status = 'external'
  loop
    if (r.n_sire is null and r.sire_id is not null and not private.descends_from(r.sire_id, r.real_id))
       or (r.n_dam is null and r.dam_id is not null and not private.descends_from(r.dam_id, r.real_id)) then
      insert into private.repair_log (what, row_id, before)
      values ('animals.parents', r.real_id, jsonb_build_object('sire_id', r.n_sire, 'dam_id', r.n_dam));
      perform private.fill_parents(r.real_id, r.sire_id, r.dam_id);
    end if;
  end loop;
end $$;

-- 4) 분양 글의 사진: 지금 개체 사진과 다르면 맞추고, 개체가 없어졌고 파일도 없으면 비운다
with cur as (
  select p.id, p.attach #> '{animal,photo_path}' as old_path,
         case when a.id is not null then coalesce(to_jsonb(a.photo_path), 'null'::jsonb)
              when exists (select 1 from storage.objects o
                            where o.bucket_id = 'animal-photos' and o.name = p.attach #>> '{animal,photo_path}')
              then p.attach #> '{animal,photo_path}'
              else 'null'::jsonb end as new_path
    from public.posts p
    left join public.animal_shares sh on sh.token = p.attach ->> 'resume'
    left join public.animals a on a.id = sh.animal_id
   where p.attach ->> 'kind' = 'adopt' and p.attach #>> '{animal,photo_path}' is not null
), bad as (
  select * from cur where old_path <> new_path
), logged as (
  insert into private.repair_log (what, row_id, before)
  select 'posts.photo_path', id, jsonb_build_object('photo_path', old_path) from bad
)
update public.posts p set attach = jsonb_set(p.attach, '{animal,photo_path}', bad.new_path) from bad where p.id = bad.id;

revoke all on function private.on_weight_insert(), private.on_feeding_insert(), private.descends_from(uuid, uuid),
  private.fill_parents(uuid, uuid, uuid), private.ensure_external(uuid, jsonb), private.on_animal_unsold(),
  private.sync_adopt_photo(), private.run_daily() from public, anon, authenticated;
