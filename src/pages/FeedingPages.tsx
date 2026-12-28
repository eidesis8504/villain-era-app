// 급여 기록 목록(개체별)과 한꺼번에 기록(여러 개체)
import { useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { Check, ChevronRight, TriangleAlert } from 'lucide-react'
import { Screen } from '../app/Screen'
import { useUI } from '../app/ui'
import { useKeeper, useRefresh, type Animal } from '../data/keeper'
import { today } from '../lib/date'
import { bulkLastFood, FEED_RESULT_LABEL, FEED_RESULTS, REFUSE_ALERT, type Feeding, type FeedResult } from '../lib/feeding'
import { nm, sexMark } from '../lib/format'
import { bulkDefaultFood, defaultFood, getFoodPreset } from '../lib/products'
import { spOf } from '../lib/species'
import { errMsg, supabase } from '../lib/supabase'
import { ErrorBox, Field, Seg, Spinner } from '../ui/kit'
import { FeedingSheet } from './FeedingSheet'
import { FeedMark, FeedStrip } from './FeedStrip'
import { AnimalThumb, NoKept } from './shared'

export function feedLine(s: { daysSince: number | null; refuseStreak: number; last: Feeding | null }) {
  if (!s.last) return '급여 기록 없음'
  const when = s.daysSince === 0 ? '오늘' : `${s.daysSince}일 전`
  return `${when} · ${FEED_RESULT_LABEL[s.last.result]}` + (s.refuseStreak >= 2 ? ` · 연속 거부 ${s.refuseStreak}회` : '')
}

export function FeedingListPage() {
  const { id = '' } = useParams()
  const k = useKeeper()
  const [sheet, setSheet] = useState<{ edit: Feeding | null } | null>(null)
  const a = k.A(id)

  if (k.error) return <Screen title="급여" back="/feedings"><ErrorBox error={k.error} onRetry={k.retry} /></Screen>
  if (k.loading || (k.fetching && !a)) return <Screen title="급여" back="/feedings"><Spinner center /></Screen>
  if (!a) return <Screen title="급여" back="/feedings"><div className="empty">개체를 찾을 수 없어요</div></Screen>

  const list = [...k.fs(a.id)].reverse()
  const s = k.feedSum(a.id)
  const months = new Map<string, Feeding[]>()
  for (const x of list) {
    const m = x.fed_on.slice(0, 7)
    months.set(m, [...(months.get(m) ?? []), x])
  }
  const warn = s.refuseStreak >= REFUSE_ALERT

  return (
    <Screen title={`급여 · ${nm(a)}`} back={`/animals/${a.id}`}>
      <div className="page">
        <div className="card card-pad">
          <div className={`h-title${warn || s.overdue ? ' warn' : ''}`}>{feedLine(s)}</div>
          <div className="meta" style={{ margin: '2px 0 14px' }}>{a.feed_every_days ? `${a.feed_every_days}일마다 급여` : '급여 주기를 아직 정하지 않았어요'}</div>
          <FeedStrip list={k.fs(a.id)} />
        </div>
        {warn && (
          <div className="note warn">
            <TriangleAlert size={20} />
            <span>
              {s.refuseStreak}번 이어서 먹지 않았어요. 온도·습도·탈피 여부와 체중 변화를 함께 확인해 보세요. 계속되면 파충류 진료 병원 상담을 권해요.
            </span>
          </div>
        )}
        <button type="button" className="btn btn-primary" onClick={() => setSheet({ edit: null })}>
          급여 기록
        </button>
        {[...months].map(([m, rows]) => (
          <section key={m}>
            <h2 className="grp">
              {m.slice(0, 4)}년 {Number(m.slice(5))}월
            </h2>
            <div className="rows log">
              {rows.map((x) => (
                <button type="button" key={x.id} data-test="feeding-row" className="row" onClick={() => setSheet({ edit: x })}>
                  <span className="log-d">{Number(x.fed_on.slice(8, 10))}일</span>
                  <span className="grow">
                    <span className="row-t">{[x.food, x.amount].filter(Boolean).join(' ') || '먹이를 적지 않았어요'}</span>
                    {x.note && <span className="meta">{x.note}</span>}
                  </span>
                  <FeedMark r={x.result} />
                </button>
              ))}
            </div>
          </section>
        ))}
        {!list.length && <div className="empty">아직 급여 기록이 없어요</div>}
      </div>
      {sheet && <FeedingSheet k={k} animal={a} edit={sheet.edit} onClose={() => setSheet(null)} />}
    </Screen>
  )
}

export function FeedingBulkPage() {
  const k = useKeeper()
  const nav = useNavigate()
  const ui = useUI()
  const refresh = useRefresh()
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [result, setResult] = useState<FeedResult>('ate')
  // 먹이 칸: 마지막으로 적은 먹이를 미리 적어 두고, 없으면 내 사료(제품 QR로 기억한 먹이. 사육 중인 개체가 모두 급여 대상 종일 때만).
  // 제품 화면에서 사료를 고르고 왔거나 직접 적으면 그 값을 쓴다
  const [preset] = useState(() => getFoodPreset())
  const loc = useLocation()
  const [picked, setFood] = useState<string | null>((loc.state as { food?: string } | null)?.food ?? null)
  const food = picked ?? defaultFood(bulkLastFood(k.owned, sel, k.feedings), bulkDefaultFood(k.owned.map(spOf), preset))
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  // 확인이 필요한 개체(주기 초과·연속 거부)를 위로
  const { need, rest } = useMemo(() => {
    const score = (id: string) => {
      const s = k.feedSum(id)
      return (s.refuseStreak >= REFUSE_ALERT ? 2 : 0) + (s.overdue ? 1 : 0)
    }
    const all = [...k.owned].sort((x, y) => score(y.id) - score(x.id) || (x.code < y.code ? -1 : 1))
    return { need: all.filter((x) => score(x.id) > 0), rest: all.filter((x) => !score(x.id)) }
  }, [k])
  const owned = [...need, ...rest]

  if (k.error) return <Screen title="한꺼번에 급여 기록" back="/"><ErrorBox error={k.error} onRetry={k.retry} /></Screen>
  if (k.loading) return <Screen title="한꺼번에 급여 기록" back="/"><Spinner center /></Screen>
  if (!owned.length) return <Screen title="한꺼번에 급여 기록" back="/"><NoKept any={k.animals.length > 0} /></Screen>

  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const allOn = sel.size === owned.length

  const save = async () => {
    if (!sel.size || saving.current) return
    saving.current = true
    setBusy(true)
    const T = today()
    const rows = [...sel].map((animal_id) => ({ animal_id, fed_on: T, result, food: food.trim().slice(0, 30) }))
    const { error } = await supabase.from('feedings').insert(rows)
    if (error) ui.toast(errMsg(error, '급여 기록을 저장하지 못했어요'), 'warn')
    else {
      setSel(new Set())
      await refresh('feedings', 'notifications')
      ui.toast(`${rows.length}마리 급여 기록 · ${FEED_RESULT_LABEL[result]}${rows[0].food ? ' · ' + rows[0].food : ''}`)
    }
    // 목록을 다시 받을 때까지 버튼을 막아, 한 번 더 눌러 두 번 저장되지 않게 한다
    saving.current = false
    setBusy(false)
  }

  const rows = (list: Animal[]) => (
    <div className="rows">
      {list.map((x) => {
        const s = k.feedSum(x.id)
        const on = sel.has(x.id)
        return (
          <div key={x.id} className="row care" onClick={() => toggle(x.id)}>
            {/* 누르면 바깥 줄의 onClick이 받는다 (줄 어디를 눌러도 골라진다) */}
            <button type="button" role="checkbox" aria-checked={on} className="care-main">
              <span aria-hidden className={`check${on ? ' on' : ''}`}>
                {on && <Check size={16} />}
              </span>
              <AnimalThumb path={x.photo_path} mark={sexMark(x.sex)} size={44} />
              <span className="grow">
                <span className="row-t">{x.name ? nm(x) : x.code}</span>
                <span className={`meta${s.refuseStreak >= REFUSE_ALERT || s.overdue ? ' warn' : ''}`}>{feedLine(s)}</span>
              </span>
            </button>
            <button
              type="button"
              aria-label={`${nm(x)} 급여 기록 보기`}
              onClick={(e) => {
                e.stopPropagation()
                nav(`/animals/${x.id}/feeding`)
              }}
              className="icon-btn"
              style={{ marginRight: -12 }}
            >
              <ChevronRight size={18} className="chev" />
            </button>
          </div>
        )
      })}
    </div>
  )

  return (
    <Screen
      title="한꺼번에 급여 기록"
      back="/"
      footer={
        <div className="foot">
          <button type="button" data-test="bulk-save" className="btn btn-primary" onClick={save} disabled={!sel.size || busy}>
            {busy ? '저장 중…' : sel.size ? `선택한 ${sel.size}마리 기록` : '기록할 개체를 골라 주세요'}
          </button>
        </div>
      }
    >
      <div className="page">
        <div className="card card-pad stack">
          <Field label="오늘 결과">
            <Seg label="오늘 결과" items={FEED_RESULTS.map((r) => [r, FEED_RESULT_LABEL[r]] as const)} value={result} onChange={setResult} />
          </Field>
          <Field label="먹이 · 선택">
            <input className="input" data-test="bulk-food" value={food} maxLength={30} onChange={(e) => setFood(e.target.value)} placeholder="예: 슈퍼푸드(CGD), 귀뚜라미, 육류" />
          </Field>
        </div>
        <section className="sec">
          <div className="sec-h">
            <h2 className="h-title">
              {need.length ? '확인이 필요해요' : '사육 중'} <span className="sec-n">{need.length || owned.length}</span>
            </h2>
            <button type="button" className="lnk blue" onClick={() => setSel(allOn ? new Set() : new Set(owned.map((x) => x.id)))}>
              {allOn ? '선택 해제' : `${owned.length}마리 모두 선택`}
            </button>
          </div>
          {rows(need.length ? need : rest)}
        </section>
        {need.length > 0 && rest.length > 0 && (
          <section className="sec">
            <h2 className="h-title">
              나머지 <span className="sec-n off">{rest.length}</span>
            </h2>
            {rows(rest)}
          </section>
        )}
      </div>
    </Screen>
  )
}
