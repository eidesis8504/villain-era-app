import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import { Screen } from '../app/Screen'
import { useToday } from '../app/useToday'
import { useKeeper, type Animal, type Weight } from '../data/keeper'
import { gap, yd } from '../lib/date'
import { fd, fw, nm, sexMark } from '../lib/format'
import { ErrorBox, Spinner } from '../ui/kit'
import { FeedStrip } from './FeedStrip'
import { AnimalThumb, NoKept } from './shared'
import { WeightSheet } from './sheets'

export function WeightPage() {
  const { id = '' } = useParams()
  const k = useKeeper()
  const [sheet, setSheet] = useState<{ edit: Weight | null } | null>(null)
  const a = k.A(id)

  if (k.error) return <Screen title="체중" back="/weights"><ErrorBox error={k.error} onRetry={k.retry} /></Screen>
  if (k.loading || (k.fetching && !a)) return <Screen title="체중" back="/weights"><Spinner center /></Screen>
  if (!a) return <Screen title="체중" back="/weights"><div className="empty">개체를 찾을 수 없어요</div></Screen>

  const w = k.ws(a.id)
  const l = k.lastW(a.id)
  const gs = w.map((x) => x.grams)
  const mx = gs.length ? Math.max(...gs) : 1
  const mn = gs.length ? Math.min(...gs) : 0
  // hi·lo는 그래프를 그릴 때만 쓰는 여백이다. 글자로는 실제로 잰 값(mx·mn)을 보여 준다
  const pd = (mx - mn) * 0.12 || 1
  const hi = mx + pd
  const lo = Math.max(0, mn - pd)
  const y = (g: number) => (1 - (g - lo) / (hi - lo)) * 100
  const pts = w.map((x, i) => [w.length > 1 ? (i / (w.length - 1)) * 100 : 50, y(x.grams)])
  const line = pts.map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' ')
  const area = pts.length ? `${pts[0][0].toFixed(2)},100 ${line} ${pts[pts.length - 1][0].toFixed(2)},100` : ''
  const days = w.length > 1 ? gap(w[0].measured_on, w[w.length - 1].measured_on) : 0
  const rate = days ? ((w[w.length - 1].grams - w[0].grams) / days) * 30 : null
  const warn = !!(l && l.diff !== null && l.diff < 0)

  return (
    <Screen title={`체중 · ${nm(a)}`} back={`/animals/${a.id}`}>
      <div className="page">
        {l ? (
          <div className="card card-pad">
            <div className="wt-h">
              <div>
                <div className="wt-v">{fw(l.g)}</div>
                <div className={`meta${warn ? ' warn' : ''}`}>
                  {yd(l.date)} · {l.diff === null ? '첫 측정' : `직전보다 ${fd(l.diff)}`}
                </div>
              </div>
              {rate !== null && (
                <div className="num">
                  <b>{(rate >= 0 ? '+' : '−') + fw(Math.abs(rate))}</b>
                  <span>월 평균 성장</span>
                </div>
              )}
            </div>
            <div className="wt-c">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <polygon points={area} fill="var(--blue-soft)" opacity={0.7} />
                <polyline points={line} fill="none" stroke="var(--blue)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </svg>
              <span className="wt-g top" style={{ top: `${y(mx)}%` }}>
                <span>{mx === mn ? fw(mx) : `최고 ${fw(mx)}`}</span>
              </span>
              {mx !== mn && (
                <span className="wt-g low" style={{ top: `${y(mn)}%` }}>
                  <span>최저 {fw(mn)}</span>
                </span>
              )}
              {pts.map((p, i) => {
                const drop = i > 0 && w[i].grams < w[i - 1].grams
                const last = i === pts.length - 1
                // 점이 많으면 서로 겹치므로 줄어든 때와 마지막만 찍는다
                return (last || drop || pts.length <= 16) && <i key={i} className={`${drop ? 'warn' : ''}${last ? ' last' : ''}`} style={{ left: `${p[0]}%`, top: `${p[1]}%` }} />
              })}
            </div>
            <div className="wt-x">
              {w.length > 1 && <span>{yd(w[0].measured_on)}</span>}
              <span>{w.length}회 측정</span>
              <span>{yd(l.date)}</span>
            </div>
            <div className="wt-f">
              <div className="label">최근 30일 급여</div>
              <FeedStrip list={k.fs(a.id)} />
            </div>
          </div>
        ) : (
          <div className="empty-card">
            <div className="row-t">아직 체중 기록이 없어요</div>
            <div className="hint">첫 체중을 재면 성장 그래프가 생겨요</div>
          </div>
        )}

        {warn && (
          <div className="note warn">
            <TriangleAlert size={20} />
            <span>직전 측정보다 {fw(Math.abs(l!.diff!))} 줄었어요. 급여·탈피·산란 여부를 확인해 주세요</span>
          </div>
        )}

        <button type="button" className="btn btn-primary" onClick={() => setSheet({ edit: null })}>
          체중 기록
        </button>

        {w.length > 0 && (
          <section className="sec">
            <h2 className="h-title">측정 기록</h2>
            <div className="rows log">
              {[...w].reverse().map((x) => {
                const p = w[w.indexOf(x) - 1]
                const df = p ? Math.round((x.grams - p.grams) * 10) / 10 : null
                return (
                  <button type="button" key={x.id} data-test="weight-row" className="row" onClick={() => setSheet({ edit: x })}>
                    <span className="log-d full">{yd(x.measured_on)}</span>
                    <span className="grow row-t">{fw(x.grams)}</span>
                    <span className={`row-v${df !== null && df < 0 ? ' warn' : ''}`}>{df === null ? '첫 측정' : fd(df)}</span>
                    <ChevronRight size={18} className="chev" />
                  </button>
                )
              })}
            </div>
          </section>
        )}
      </div>
      {sheet && <WeightSheet k={k} animal={a} edit={sheet.edit} onClose={() => setSheet(null)} />}
    </Screen>
  )
}

export function WeightAllPage() {
  const nav = useNavigate()
  const k = useKeeper()
  const [sheet, setSheet] = useState<Animal | null>(null)
  const T = useToday()
  const items = k.owned.map((a) => {
    const l = k.lastW(a.id)
    return { a, l, days: l ? gap(l.date, T) : Infinity }
  })
  // 잰 지 오래된 아이부터 (한 번도 재지 않은 아이가 맨 위)
  const due = items.filter((x) => x.days >= 14).sort((x, y) => (x.days === y.days ? 0 : y.days - x.days))
  const rest = items.filter((x) => x.days < 14)

  const rows = (list: typeof items) => (
    <div className="rows cols">
      {list.map(({ a, l, days }) => (
        <div key={a.id} className="row care" onClick={() => nav(`/animals/${a.id}/weight`)}>
          {/* 누르면 바깥 줄의 onClick이 받는다 (줄 어디를 눌러도 열린다) */}
          <button type="button" className="care-main">
            <AnimalThumb path={a.photo_path} mark={sexMark(a.sex)} size={44} />
            <span className="grow">
              <span className="row-t">{a.name ? nm(a) : a.code}</span>
              <span className="meta">
                {l ? `${fw(l.g)} · ${days ? `${days}일 전` : '오늘'}` : '아직 재지 않았어요'}
                {l && l.diff !== null && l.diff < 0 && <span className="warn"> · {fd(l.diff)}</span>}
              </span>
            </span>
          </button>
          <button
            type="button"
            className="btn btn-plain btn-xs"
            aria-label={`${nm(a)} 체중 기록`}
            onClick={(e) => {
              e.stopPropagation()
              setSheet(a)
            }}
          >
            체중 기록
          </button>
        </div>
      ))}
    </div>
  )

  return (
    <Screen title="체중 측정" back="/" wide>
      {k.error ? (
        <ErrorBox error={k.error} onRetry={k.retry} />
      ) : k.loading ? (
        <Spinner center />
      ) : !items.length ? (
        <NoKept any={k.animals.length > 0} />
      ) : (
        <div className="page">
          {due.length > 0 && (
            <section className="sec">
              <h2 className="h-title">
                잴 때가 됐어요 <span className="sec-n">{due.length}</span>
              </h2>
              {rows(due)}
            </section>
          )}
          {rest.length > 0 && (
            <section className="sec">
              <h2 className="h-title">
                2주 안에 잰 아이 <span className="sec-n off">{rest.length}</span>
              </h2>
              {rows(rest)}
            </section>
          )}
        </div>
      )}
      {sheet && <WeightSheet k={k} animal={sheet} onClose={() => setSheet(null)} />}
    </Screen>
  )
}
