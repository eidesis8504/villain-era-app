// 최근 30일 급여 띠 (급여 화면·체중 화면·분양 이력서가 함께 쓴다)
import { addD, today, yd } from '../lib/date'
import { FEED_RESULT_LABEL, FEED_RESULTS, type FeedResult } from '../lib/feeding'

export const RESULT_COLOR: Record<FeedResult, string> = {
  ate: 'var(--blue)',
  partial: 'var(--blue-mid)',
  refused: 'var(--warn)',
  unknown: 'var(--gray-mid)',
}

// 급여 결과 표시: 띠와 같은 색 네모 + 이름
export function FeedMark({ r }: { r: FeedResult }) {
  return (
    <span className={`mark${r === 'refused' ? ' warn' : ''}`}>
      <i style={{ background: RESULT_COLOR[r] }} />
      {FEED_RESULT_LABEL[r]}
    </span>
  )
}

// 최근 30일 급여 띠: 하루 한 칸, 그날의 마지막 결과 색
// bare: 색 이름표와 날짜 없이 띠만
export function FeedStrip({ list, days = 30, now, bare }: { list: { fed_on: string; result: FeedResult }[]; days?: number; now?: string; bare?: boolean }) {
  const T = now ?? today()
  const byDay = new Map<string, FeedResult>()
  for (const x of list) byDay.set(x.fed_on, x.result)
  const cells = Array.from({ length: days }, (_, i) => addD(T, i - days + 1))
  const count = (r: FeedResult | undefined) => cells.filter((d) => byDay.get(d) === r).length
  const summary = [...FEED_RESULTS.map((r) => `${FEED_RESULT_LABEL[r]} ${count(r)}일`), `기록 없음 ${count(undefined)}일`].join(', ')
  return (
    <div className="strip">
      <div className="strip-c" style={{ gridTemplateColumns: `repeat(${days}, 1fr)` }} role="img" aria-label={`최근 ${days}일 급여 기록: ${summary}`}>
        {cells.map((d) => {
          const r = byDay.get(d)
          return <span key={d} title={r ? `${yd(d)} ${FEED_RESULT_LABEL[r]}` : yd(d)} style={{ background: r ? RESULT_COLOR[r] : 'var(--surface2)' }} />
        })}
      </div>
      {!bare && (
        <div className="strip-l">
          <span>{yd(cells[0]).slice(3)}</span>
          {FEED_RESULTS.map((r) => (
            <span key={r}>
              <i style={{ background: RESULT_COLOR[r] }} /> {FEED_RESULT_LABEL[r]}
            </span>
          ))}
          <span>오늘</span>
        </div>
      )}
    </div>
  )
}
