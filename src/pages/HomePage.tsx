import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Bell, Check, ChevronRight, Egg, Network, Utensils, Weight } from 'lucide-react'
import { InstallHint } from '../app/InstallHint'
import { displayName, useMe } from '../app/auth'
import { useViewport } from '../app/layout'
import { Screen } from '../app/Screen'
import { useToday } from '../app/useToday'
import { useToggleCheck } from '../data/actions'
import { useNotices, useNotifications, usePopularPosts } from '../data/community'
import { useChecks, useKeeper, useTodos, type Animal } from '../data/keeper'
import { gap, yd } from '../lib/date'
import { REFUSE_ALERT } from '../lib/feeding'
import { nm, sexMark } from '../lib/format'
import { dayLabel, dDay, feedReason, homeHeadline, homeSummary } from '../lib/home'
import { noticeSeen, seeNotice } from '../lib/notice'
import { todosOn } from '../lib/todo'
import { Avatar, ErrorBox, Spinner } from '../ui/kit'
import { FeedingSheet } from './FeedingSheet'
import { AnimalThumb, PostRow, todoRow } from './shared'
import { SurveyCard } from './SurveyCard'

// 한 번에 보여 줄 챙길 아이 수. 나머지는 '더 보기'로 급여 화면에서 본다
const CARE_MAX = 4
const LAY_MAX = 5

// 홈: 오늘 요약(큰 제목) → 오늘 챙길 아이들 → 할 일 → 사육 관리 → 커뮤니티 인기글
export default function HomePage() {
  const { desk, tablet } = useViewport()
  const nav = useNavigate()
  const { profile } = useMe()
  const k = useKeeper()
  const tq = useTodos()
  const cq = useChecks()
  const todos = tq.data ?? []
  const checks = cq.data ?? []
  const notice = useNotices().data?.[0]
  const popular = usePopularPosts()
  const unread = (useNotifications().data ?? []).filter((n) => !n.read_at).length
  const toggle = useToggleCheck()
  const [feedFor, setFeedFor] = useState<Animal | null>(null)

  // 받은 기록만 보여 준다: 불러오는 중이거나 실패했을 때 '없음'이나 0으로 보이지 않게
  const ready = !k.loading && !k.error
  const todoReady = !!tq.data && !!cq.data
  const failed = [tq, cq].filter((q) => q.error && !q.data)
  const error = k.error ?? failed[0]?.error
  const retry = () => {
    k.retry()
    failed.forEach((q) => void q.refetch())
  }

  const T = useToday()
  const rows = todosOn(todos, T).map((t) => todoRow(t, T, checks, T))
  const done = rows.filter((r) => r.on).length
  const month = T.slice(0, 7)
  const measured = k.owned.filter((a) => k.lastW(a.id)?.date.startsWith(month)).length
  const eggs = k.clutches.reduce((n, c) => n + k.incub(c), 0)
  // 7일 안 부화 예정(인큐 중인 알이 남은 차수) · 산란 예정(그라비드 확인 후 아직 산란 전)
  const soon = k.clutches.filter((c) => k.incub(c) > 0 && c.expected_from && gap(T, c.expected_from) <= 7)
  const soonEggs = soon.reduce((n, c) => n + k.incub(c), 0)
  const layDue = k.breeders
    .filter((b) => {
      if (!b.gravid_on || !b.lay_expected_on || k.A(b.female_id)?.status !== 'keeping') return false
      const laidAfter = k.clutches.some((c) => c.dam_id === b.female_id && c.laid_on >= b.gravid_on!)
      return !laidAfter && gap(T, b.lay_expected_on) <= 7
    })
    .sort((x, y) => (x.lay_expected_on! < y.lay_expected_on! ? -1 : 1))
  // 급여 확인 필요: 이어서 거부한 아이 먼저, 그다음 급여가 오래된 순
  const feedAttn = k.owned
    .map((x) => ({ x, s: k.feedSum(x.id) }))
    .filter(({ s }) => s.overdue || s.refuseStreak >= REFUSE_ALERT)
    .sort((a, b) => Number(b.s.refuseStreak >= REFUSE_ALERT) - Number(a.s.refuseStreak >= REFUSE_ALERT) || (b.s.daysSince ?? 0) - (a.s.daysSince ?? 0))
  const care = new Set([...feedAttn.map(({ x }) => x.id), ...layDue.map((b) => b.female_id)]).size
  const noAnimals = ready && k.animals.length === 0
  const showTodos = todoReady && !k.loading
  const hidden = Math.max(0, feedAttn.length - CARE_MAX)

  return (
    <Screen title={desk ? '홈' : undefined} right={desk ? { label: '개체 등록', onClick: () => nav('/animals/new') } : undefined} wide>
      <div className="home" style={desk || tablet ? { gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)' } : undefined}>
        {!desk && (
          <div className="span-all home-top">
            <span className="home-brand">VILLAIN ERA</span>
            <button type="button" className="icon-btn" aria-label={unread ? `알림 ${unread}개` : '알림'} data-test="home-alerts" onClick={() => nav('/alerts')}>
              <Bell size={24} />
              {unread > 0 && (
                <span className="dot-badge" style={{ top: 3, right: 1 }}>
                  {unread}
                </span>
              )}
            </button>
            <button type="button" className="icon-btn" aria-label="전체" data-test="nav-more" onClick={() => nav('/more')}>
              <Avatar name={displayName(profile)} url={profile.avatar_url} size={34} />
            </button>
          </div>
        )}

        {/* 알림 줄은 한 번에 하나만: 먼저 나온 것 하나만 보인다. 읽거나 답하면 사라지는 것부터 둔다 */}
        <div className="span-all one-note">
          {notice && !noticeSeen(notice.id) && (
            <button
              type="button"
              className="notice"
              data-test="home-notice"
              onClick={() => {
                seeNotice(notice.id)
                nav('/notices')
              }}
            >
              <b>공지</b>
              <span className="grow ellipsis">{notice.title}</span>
              <ChevronRight size={18} className="chev" />
            </button>
          )}
          <SurveyCard />
          {ready && <InstallHint hasRecords={k.animals.length > 0} />}
        </div>

        <div>
          <div className="home-head">
            <div className="meta">{dayLabel(T)}</div>
            {noAnimals ? (
              <>
                <h1 className="h-display">첫 개체를 등록해 보세요</h1>
                <p>개체를 등록하면 체중·산란·혈통 기록이 한곳에 모이고, 서버에 자동으로 저장돼요.</p>
                <button type="button" className="btn btn-primary" data-test="home-first-animal" onClick={() => nav('/animals/new')}>
                  개체 등록
                </button>
              </>
            ) : (
              showTodos && <h1 className="h-display">{ready ? homeSummary(care, rows.length, done) : homeHeadline(rows.length, done)}</h1>
            )}
          </div>
          {error && <ErrorBox error={error} onRetry={retry} />}
          {!error && !noAnimals && !showTodos && <Spinner center />}

          {ready && care > 0 && (
            <section className="sec" data-test="attention">
              <h2 className="h-title">오늘 챙길 아이들</h2>
              <div className="rows">
                {feedAttn.slice(0, CARE_MAX).map(({ x, s }) => (
                  <div key={x.id} className="row care">
                    <button type="button" className="care-main" data-test={s.refuseStreak >= REFUSE_ALERT ? 'feed-refuse' : 'feed-attention'} onClick={() => nav(`/animals/${x.id}`)}>
                      <AnimalThumb path={x.photo_path} mark={sexMark(x.sex)} size={52} radius={12} />
                      <span className="grow">
                        <span className="row-t ellipsis">{x.name ? nm(x) : x.code}</span>
                        <span className="meta warn">{feedReason(s)}</span>
                      </span>
                    </button>
                    <button type="button" className="btn btn-outline btn-xs" aria-label={`${x.name ? nm(x) : x.code} 급여 기록`} onClick={() => setFeedFor(x)}>
                      급여 기록
                    </button>
                  </div>
                ))}
                {hidden > 0 && (
                  <button type="button" className="row more" onClick={() => nav('/feedings')}>
                    급여할 아이 {hidden}마리 더 보기 <ChevronRight size={18} className="chev" />
                  </button>
                )}
                {layDue.slice(0, LAY_MAX).map((b) => {
                  const x = k.A(b.female_id)
                  return (
                    <button type="button" key={b.female_id} className="row" data-test="lay-due" onClick={() => nav(`/clutch/${b.female_id}`)}>
                      <AnimalThumb path={x?.photo_path ?? null} mark={sexMark('F')} size={52} radius={12} />
                      <span className="grow">
                        <span className="row-t ellipsis">{x && !x.name ? x.code : nm(x)}</span>
                        <span className="meta">산란 예정 {yd(b.lay_expected_on).slice(3)} · 산란통 준비</span>
                      </span>
                      <span className="tag warn">{dDay(gap(T, b.lay_expected_on!))}</span>
                    </button>
                  )
                })}
                {layDue.length > LAY_MAX && (
                  <button type="button" className="row more" onClick={() => nav('/clutch')}>
                    산란 예정 {layDue.length - LAY_MAX}마리 더 보기 <ChevronRight size={18} className="chev" />
                  </button>
                )}
              </div>
            </section>
          )}

          {showTodos && (!noAnimals || rows.length > 0) && (
            <section className="sec">
              <div className="sec-h">
                <h2 className="h-title">
                  할 일{' '}
                  {rows.length > 0 && (
                    <span className="sec-n">
                      {done}/{rows.length}
                    </span>
                  )}
                </h2>
                <button type="button" className="lnk" data-test="home-todo" onClick={() => nav('/todo')}>
                  전체 보기 <ChevronRight size={16} />
                </button>
              </div>
              {rows.length > 0 ? (
                <div className="rows">
                  {rows.map((r) => (
                    <button
                      type="button"
                      key={r.t.id}
                      role="checkbox"
                      aria-checked={r.on}
                      className={`row${r.on ? ' done' : ''}`}
                      onClick={() => toggle.mutate({ todoId: r.t.id, day: T, on: !r.on })}
                    >
                      <span className={`check${r.on ? ' on' : ''}`}>{r.on && <Check size={16} />}</span>
                      <span className="row-t grow">{r.t.title}</span>
                      <span className="row-v">{r.time}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <button type="button" className="rows add-row" onClick={() => nav('/todo', { state: { add: true } })}>
                  오늘은 정해 둔 할 일이 없어요 <span className="blue">할 일 추가</span>
                </button>
              )}
            </section>
          )}
        </div>

        <div>
          <section className="sec">
            <h2 className="h-title">사육 관리</h2>
            <div className="tiles">
              <button type="button" className="tile" data-test="tile-feed" onClick={() => nav('/feedings')}>
                <span className="tile-h">
                  <Utensils size={20} /> 급여
                </span>
                {!ready ? (
                  <span className="tile-v">-</span>
                ) : feedAttn.length > 0 ? (
                  <span className="tile-v warn">
                    {feedAttn.length}
                    <small>마리 확인 필요</small>
                  </span>
                ) : (
                  <span className="tile-v txt">{k.owned.length ? '확인할 것 없음' : '한꺼번에 기록'}</span>
                )}
              </button>
              <button type="button" className="tile" data-test="tile-weight" onClick={() => nav('/weights')}>
                <span className="tile-h">
                  <Weight size={20} /> 체중
                </span>
                {ready ? (
                  <span className="tile-v">
                    {measured}
                    <small>/ {k.owned.length} 이번 달 측정</small>
                  </span>
                ) : (
                  <span className="tile-v">-</span>
                )}
              </button>
              <button type="button" className="tile" data-test="tile-clutch" onClick={() => nav('/clutch')}>
                <span className="tile-h">
                  <Egg size={20} /> 산란
                </span>
                {ready ? (
                  <span className="tile-v">
                    {eggs}
                    <small>개 부화 중{soonEggs ? ` · 7일 안 ${soonEggs}` : ''}</small>
                  </span>
                ) : (
                  <span className="tile-v">-</span>
                )}
              </button>
              <button type="button" className="tile" data-test="tile-lineage" onClick={() => nav('/lineage')}>
                <span className="tile-h">
                  <Network size={20} /> 혈통
                </span>
                <span className="tile-v txt">페어링 검사</span>
              </button>
            </div>
          </section>

          <section className="sec">
            <div className="sec-h">
              <h2 className="h-title">커뮤니티 인기글</h2>
              <button type="button" className="lnk" onClick={() => nav('/community')}>
                더 보기 <ChevronRight size={16} />
              </button>
            </div>
            {popular.isPending && <Spinner center />}
            {popular.error && !popular.data && <ErrorBox error={popular.error} onRetry={() => popular.refetch()} />}
            {popular.data && !popular.data.length && <div className="empty">아직 커뮤니티 글이 없어요</div>}
            {!!popular.data?.length && (
              <div className="rows">
                {popular.data.map((p) => (
                  <PostRow key={p.id} p={p} />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
      {feedFor && <FeedingSheet k={k} animal={feedFor} onClose={() => setFeedFor(null)} />}
    </Screen>
  )
}
