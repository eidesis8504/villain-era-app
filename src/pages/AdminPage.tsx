// 운영자 전용 '검증 현황': 반응 숫자, 의견·설문·오류, 신고 처리, 문의함
import { useQueryClient } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { displayName, useAuth } from '../app/auth'
import { Screen } from '../app/Screen'
import { useUI } from '../app/ui'
import {
  moderate,
  useAdminErrors,
  useAdminFeedback,
  useAdminMetrics,
  useAdminReports,
  useAdminSurveys,
  type AdminMetrics,
  type ModerateAction,
  type ReportRow,
} from '../data/admin'
import { useSupportRooms, type RoomRow } from '../data/chat'
import { REPORT_REASONS } from '../data/safety'
import { needsReply, previewText } from '../lib/chat'
import { gap, isoDay, md, relTime, yd } from '../lib/date'
import { judge, type Verdict } from '../lib/metrics'
import { errMsg, supabase } from '../lib/supabase'
import { Chips, ErrorBox, Field, Spinner } from '../ui/kit'
import { RoomItem } from './ChatViews'
import { NotFound } from './InfoPages'

const TABS = [
  ['stats', '현황'],
  ['feedback', '의견'],
  ['survey', '설문'],
  ['errors', '오류'],
  ['reports', '신고'],
  ['inquiry', '문의'],
] as const
type Tab = (typeof TABS)[number][0]

const pctTxt = (v: number | null) => (v === null ? '—' : `${v}%`)
const VERDICT: Record<Verdict, { color: string; label: string }> = {
  pass: { color: 'var(--blue)', label: '기준 이상' },
  fail: { color: 'var(--warn)', label: '기준 미달' },
  small: { color: 'var(--muted)', label: '표본 부족' },
}

function Criterion({ title, rate, target, sample, note }: { title: string; rate: number | null; target: number; sample: number; note: string }) {
  const v = VERDICT[judge(rate, target, sample)]
  return (
    <div className="card card-pad">
      <div className="meta">{title}</div>
      <div className="pd-t">{pctTxt(rate)}</div>
      <div className="meta" style={{ fontWeight: 600, color: v.color }}>
        {v.label} · 기준 {target}%
      </div>
      <div className="meta">{note}</div>
    </div>
  )
}

function DailyBars({ daily }: { daily: AdminMetrics['daily'] }) {
  const mx = Math.max(1, ...daily.map((d) => Math.max(d.new_users, d.active_users)))
  return (
    <div>
      <div className="bars" role="img" aria-label="최근 14일 신규·활성 사용자">
        {daily.map((d, i) => (
          <div key={d.day}>
            <span>
              <i style={{ height: `${(d.active_users / mx) * 100}%` }} />
              <i className="warn" style={{ height: `${(d.new_users / mx) * 100}%` }} />
            </span>
            <small>{i % 4 === 1 ? md(d.day) : ''}</small>
          </div>
        ))}
      </div>
      <div className="meta">
        <span className="blue">■</span> 활성 <span className="warn">■</span> 신규 · 최대 {mx}명
      </div>
    </div>
  )
}

function StatsTab({ m }: { m: AdminMetrics }) {
  const ui = useUI()
  const qc = useQueryClient()
  const [launch, setLaunch] = useState(m.launch_on)
  const [busy, setBusy] = useState(false)
  const t = m.targets
  const startRate = m.funnel.landing ? Math.round((1000 * m.funnel.started) / m.funnel.landing) / 10 : null

  const saveLaunch = async () => {
    if (busy) return
    // 빈 날짜를 저장하면 서버 집계가 계속 실패해 이 화면을 열 수 없게 된다
    if (!launch) return ui.toast('날짜를 골라 주세요', 'warn')
    setBusy(true)
    const { error } = await supabase.rpc('admin_set_config', { p_key: 'launch_on', p_value: launch })
    setBusy(false)
    if (error) return ui.toast(errMsg(error, '저장하지 못했어요'), 'warn')
    await qc.invalidateQueries({ queryKey: ['admin_metrics'] })
    ui.toast(`검증 시작일을 ${launch}로 바꿨어요`)
  }

  const box = (label: string, value: string | number, sub?: string) => (
    <div className="spec">
      <span>{label}</span>
      <b>{value}</b>
      {sub && <span>{sub}</span>}
    </div>
  )

  return (
    <div className="page">
      <div className="card specs">
        {box('방문', m.funnel.landing, '환영 화면')}
        {box('시작', m.funnel.started, startRate === null ? '' : `방문의 ${startRate}%`)}
        {box('첫 개체', m.funnel.activated, `시작의 ${pctTxt(m.funnel.activation_rate)}`)}
      </div>
      <div className="card card-pad stack">
        <Field label={`검증 시작일 · 지금 ${m.launch_on} (D+${gap(m.launch_on, m.today)})`}>
          <div className="send">
            <input type="date" aria-label="검증 시작일" data-test="admin-launch" className="input" value={launch} onChange={(e) => setLaunch(e.target.value)} />
            <button type="button" className="btn btn-outline" data-test="admin-launch-save" onClick={saveLaunch} disabled={busy || launch === m.launch_on}>
              날짜 바꾸기
            </button>
          </div>
        </Field>
        <span className="hint">시작일 이후에 처음 연 사용자만 집계해요. 운영자·시험 계정은 빠지고, 1분마다 새로 고쳐요.</span>
      </div>

      <h2 className="h-title">검증 기준</h2>
      <div className="crit">
        <Criterion title="첫 사용 (첫 개체 등록)" rate={m.funnel.activation_rate} target={t.activation} sample={m.funnel.started} note={`시작 ${m.funnel.started}명 중`} />
        <Criterion title="7일 안 재방문" rate={m.retention.d7.rate} target={t.d7} sample={m.retention.d7.eligible} note={`대상 ${m.retention.d7.eligible}명 중 ${m.retention.d7.returned}명`} />
        <Criterion title="급여 기록 30일 사용" rate={m.research.feeding.rate30} target={t.feeding30} sample={m.active.d30} note={`30일 활성 ${m.active.d30}명 기준`} />
        <div className="card card-pad">
          <div className="meta">의견 · 추천 의향</div>
          <div className="pd-t">{m.survey.nps === null ? '—' : `NPS ${m.survey.nps}`}</div>
          <div className="meta">
            설문 {m.survey.responses}건 · 의견 {m.feedback.total}건 (새 의견 {m.feedback.new})
          </div>
        </div>
      </div>

      <div className="card card-pad stack">
        <h2 className="h-title">활성 사용자</h2>
        <dl className="kv">
          <dt>활성</dt>
          <dd>
            오늘 {m.active.d1} · 7일 {m.active.d7} · 30일 {m.active.d30}
          </dd>
          <dt>재방문</dt>
          <dd>
            D1 {pctTxt(m.retention.d1.rate)} · D7 {pctTxt(m.retention.d7.rate)} · D30 {pctTxt(m.retention.d30.rate)}
          </dd>
        </dl>
        <DailyBars daily={m.daily} />
      </div>

      <div className="card card-pad stack">
        <h2 className="h-title">기능별 30일 사용률</h2>
        {m.features.map((f) => (
          <div key={f.key}>
            <div className="sec-h">
              <span className="row-x">{f.label}</span>
              <span className="meta">
                {pctTxt(f.rate)} · {f.users}명
              </span>
            </div>
            <div className="prog">
              <div style={{ width: `${Math.min(100, f.rate ?? 0)}%` }} />
            </div>
          </div>
        ))}
      </div>

      <div className="card card-pad stack">
        <h2 className="h-title">유입 경로별</h2>
        {m.sources.length === 0 && <div className="hint">아직 없어요</div>}
        <dl className="kv">
          {m.sources.map((s) => (
            <Fragment key={s.source}>
              <dt>{s.source}</dt>
              <dd>
                {s.users}명 · 첫 개체 {s.activated} · D7 {pctTxt(s.d7_rate)}
              </dd>
            </Fragment>
          ))}
        </dl>
      </div>

      <div className="card card-pad stack">
        <h2 className="h-title">기기별</h2>
        <dl className="kv">
          {m.platforms.map((p) => (
            <Fragment key={p.platform}>
              <dt>{{ ios: '아이폰·아이패드', android: '안드로이드', desktop: 'PC', other: '기타' }[p.platform] ?? p.platform}</dt>
              <dd>
                {p.users}명 · 홈 화면 앱 {p.standalone_users}
              </dd>
            </Fragment>
          ))}
        </dl>
      </div>

      <div className="card card-pad stack">
        <h2 className="h-title">리서치 기능 지표</h2>
        <dl className="kv">
          <dt>급여</dt>
          <dd>
            30일 사용 {pctTxt(m.research.feeding.rate30)} ({m.research.feeding.users30}명) · 30일 안 재기록 {pctTxt(m.research.feeding.reuse_rate)}
            <div className="meta">목표 35% · 60%</div>
          </dd>
          <dt>번식</dt>
          <dd>
            산란 암컷 등록 {m.research.breeding.breeder_users}명 중 메이팅·알 기록 {m.research.breeding.recorded_users}명 ({pctTxt(m.research.breeding.rate)})
            <div className="meta">목표 30%</div>
          </dd>
          <dt>건강</dt>
          <dd>
            30일 기록 {pctTxt(m.research.health.rate30)} ({m.research.health.users30}명)
            <div className="meta">목표 6%</div>
          </dd>
          <dt>상담 카드</dt>
          <dd>
            카드 있는 Q&A {m.research.consult.qa_with_card}건 중 채택 {m.research.consult.adopted_with_card} · 카드 없는 Q&A {m.research.consult.qa_without_card}건 중
            채택 {m.research.consult.adopted_without_card}
          </dd>
        </dl>
      </div>

      <div className="hint">
        오류 최근 7일 {m.errors.last7}건 · 처리할 신고 {m.reports.open}건
      </div>
    </div>
  )
}

function FeedbackTab() {
  const q = useAdminFeedback()
  const qc = useQueryClient()
  const ui = useUI()
  if (q.isPending) return <Spinner center />
  if (q.error && !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />
  const setStatus = async (id: number, status: 'read' | 'done') => {
    const { error } = await supabase.from('feedback').update({ status }).eq('id', id)
    if (error) return ui.toast(errMsg(error, '저장하지 못했어요'), 'warn')
    qc.invalidateQueries({ queryKey: ['admin_feedback'] })
    qc.invalidateQueries({ queryKey: ['admin_metrics'] })
  }
  return (
    <div className="page">
      {(q.data ?? []).map((f) => (
        <div key={f.id} className="card card-pad stack">
          <div className="chips wrap">
            <span className="tag">{f.kind}</span>
            {f.status === 'new' && <span className="tag warn">새 의견</span>}
            {f.status === 'done' && <span className="tag blue">반영 완료</span>}
            <span className="meta">
              {yd(isoDay(f.created_at))} · {f.path} · {f.app_version}
            </span>
          </div>
          <div className="pd-b">{f.body}</div>
          <div className="chips wrap" hidden={f.status === 'done'}>
            {f.status === 'new' && (
              <button type="button" className="btn btn-plain btn-xs" onClick={() => setStatus(f.id, 'read')}>
                읽음
              </button>
            )}
            {f.status !== 'done' && (
              <button type="button" className="btn btn-outline btn-xs" onClick={() => setStatus(f.id, 'done')}>
                반영 완료
              </button>
            )}
          </div>
        </div>
      ))}
      {!q.data?.length && <div className="empty">아직 의견이 없어요</div>}
    </div>
  )
}

function SurveyTab({ m }: { m?: AdminMetrics }) {
  const q = useAdminSurveys()
  if (q.isPending) return <Spinner center />
  if (q.error && !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />
  return (
    <div className="page">
      {m && (
        <dl className="card card-pad kv">
          <dt>응답</dt>
          <dd>{m.survey.responses}건</dd>
          <dt>추천 · 중립 · 비추천</dt>
          <dd>
            {m.survey.promoters} · {m.survey.passives} · {m.survey.detractors}
          </dd>
          <dt>NPS</dt>
          <dd>{m.survey.nps ?? '—'}</dd>
        </dl>
      )}
      {(q.data ?? []).map((s) => (
        <div key={s.user_id} className="card card-pad stack">
          <div className="chips wrap">
            <b className={s.nps >= 9 ? 'blue' : s.nps <= 6 ? 'warn' : ''}>{s.nps}점</b>
            {s.best_feature && <span className="tag">{s.best_feature}</span>}
            <span className="meta">{yd(isoDay(s.created_at))}</span>
          </div>
          {s.wish && <div className="pd-b">{s.wish}</div>}
        </div>
      ))}
      {!q.data?.length && <div className="empty">아직 설문 응답이 없어요</div>}
    </div>
  )
}

function ErrorsTab() {
  const q = useAdminErrors()
  if (q.isPending) return <Spinner center />
  if (q.error && !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />
  return (
    <div className="page">
      {(q.data ?? []).map((e) => (
        <details key={e.id} className="card card-pad">
          <summary>
            <span className="grow">
              {e.message || '(메시지 없음)'}
              <span className="meta" style={{ display: 'block' }}>
                {yd(isoDay(e.created_at))} · {e.path} · {e.app_version}
              </span>
            </span>
          </summary>
          <pre className="micro code stack-t">{e.stack}</pre>
          <div className="micro">{e.ua}</div>
        </details>
      ))}
      {!q.data?.length && <div className="empty">기록된 오류가 없어요</div>}
    </div>
  )
}

const REASON = new Map(REPORT_REASONS)
const KIND_TXT = { post: '글', comment: '댓글', user: '회원', chat: '대화' } as const

function ReportsTab() {
  const q = useAdminReports()
  const qc = useQueryClient()
  const ui = useUI()
  const nav = useNavigate()
  const [busy, setBusy] = useState<number | null>(null)
  const [cfm, setCfm] = useState('')
  if (q.isPending) return <Spinner center />
  if (q.error && !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />
  const act = async (r: ReportRow, a: ModerateAction) => {
    if (busy !== null) return
    // 되돌릴 수 없는 처리는 한 번 더 눌러야 한다
    if ((a === 'delete' || a === 'block_user') && cfm !== `${r.id}:${a}`) return setCfm(`${r.id}:${a}`)
    setCfm('')
    setBusy(r.id)
    try {
      await moderate(r, a)
      ui.toast({ hide: '숨겼어요', unhide: '숨김을 풀었어요', delete: '삭제했어요', dismiss: '신고를 기각했어요', block_user: '회원 이용을 제한했어요' }[a])
      await Promise.all(['admin_reports', 'admin_metrics', 'posts', 'post', 'comments'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    } catch (e) {
      ui.toast(errMsg(e, '처리하지 못했어요'), 'warn')
    }
    setBusy(null)
  }
  const btn = (r: ReportRow, a: ModerateAction, label: string, warn = false) => (
    <button
      type="button"
      className={`btn ${warn ? 'btn-danger' : 'btn-plain'} btn-xs`}
      data-test={`report-${a}`}
      disabled={busy === r.id}
      onClick={() => act(r, a)}
    >
      {cfm === `${r.id}:${a}` ? `한 번 더 누르면 ${label}` : label}
    </button>
  )
  return (
    <div className="page">
      <div className="hint">운영정책: 신고는 24시간 안에 확인해요 · 가입 하루가 지난 회원 3명이 신고한 글·댓글은 이미 숨겨져 있어요</div>
      {(q.data ?? []).map((r) => (
        <div key={r.id} className="card card-pad stack">
          <div className="chips wrap">
            <span className="tag">{KIND_TXT[r.target_kind]}</span>
            <span className="tag warn">{REASON.get(r.reason as never) ?? r.reason}</span>
            <span className="meta">
              {r.target_kind === 'chat' ? '신고된 회원' : '작성자'} {r.who} · {yd(isoDay(r.created_at))}
            </span>
          </div>
          <div>
            <div className="row-t">{r.preview}</div>
            {r.note && <div className="row-x">신고 내용: {r.note}</div>}
          </div>
          <div className="chips wrap">
            {(r.target_kind === 'post' || r.target_kind === 'comment') && btn(r, 'hide', '숨김')}
            {(r.target_kind === 'post' || r.target_kind === 'comment') && btn(r, 'unhide', '숨김 해제')}
            {(r.target_kind === 'post' || r.target_kind === 'comment') && btn(r, 'delete', '삭제', true)}
            {r.target_kind === 'chat' && (
              <button
                type="button"
                data-test="report-chat-open"
                className="btn btn-outline btn-xs"
                onClick={() => nav(`/admin/chat/${r.target_id}${r.target_user ? `?user=${r.target_user}` : ''}`)}
              >
                대화 보기
              </button>
            )}
            {btn(r, 'dismiss', '기각')}
            {btn(r, 'block_user', '회원 이용 제한', true)}
          </div>
        </div>
      ))}
      {!q.data?.length && <div className="empty">처리할 신고가 없어요</div>}
    </div>
  )
}

// 문의함: 회원이 보낸 문의. 답하지 않은 문의에 표시가 붙는다
function InquiryTab({ rooms }: { rooms: ReturnType<typeof useSupportRooms> }) {
  const nav = useNavigate()
  if (rooms.isPending) return <Spinner center />
  if (rooms.error && !rooms.data) return <ErrorBox error={rooms.error} onRetry={() => rooms.refetch()} />
  const list = rooms.data ?? []
  return (
    <div className="page">
      <div className="hint">전체 › 도움말·문의에서 회원이 보낸 문의예요 · 답하면 회원에게 알림이 가요</div>
      {list.length > 0 && (
        <div className="rows" data-test="inquiry-rooms">
          {list.map((r) => (
            <RoomItem
              key={r.id}
              name={displayName(r.a)}
              avatarUrl={r.a?.avatar_url}
              preview={previewText(r)}
              time={r.last_message_at ? relTime(r.last_message_at) : ''}
              unread={needsReply(r)}
              onClick={() => nav(`/admin/inquiry/${r.id}`)}
            />
          ))}
        </div>
      )}
      {!list.length && <div className="empty">아직 문의가 없어요</div>}
    </div>
  )
}

const NO_ROOMS: RoomRow[] = []

export default function AdminPage() {
  const { isAdmin, uid } = useAuth()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'stats') as Tab
  const m = useAdminMetrics()
  const inquiries = useSupportRooms(isAdmin)
  if (!isAdmin || !uid) return <NotFound />
  const waiting = (inquiries.data ?? NO_ROOMS).filter(needsReply).length
  return (
    <Screen title="검증 현황" back="/more" wide>
      <div className="page" style={{ paddingBottom: 8 }}>
        <Chips
          label="검증 현황 메뉴"
          items={TABS.map(([k, l]) => {
            const n = k === 'reports' ? m.data?.reports.open : k === 'inquiry' ? waiting : 0
            return [k, n ? `${l} ${n}` : l] as const
          })}
          value={tab}
          onChange={(k) => setParams({ tab: k }, { replace: true })}
        />
      </div>
      {tab === 'stats' && (m.data ? <StatsTab m={m.data} /> : m.isPending ? <Spinner center /> : <ErrorBox error={m.error} onRetry={() => m.refetch()} />)}
      {tab === 'feedback' && <FeedbackTab />}
      {tab === 'survey' && <SurveyTab m={m.data} />}
      {tab === 'errors' && <ErrorsTab />}
      {tab === 'reports' && <ReportsTab />}
      {tab === 'inquiry' && <InquiryTab rooms={inquiries} />}
    </Screen>
  )
}
