// 급여 기록 요약: 마지막 급여, 지난 일수, 연속 거부, 주기 초과 여부
import { gap } from './date'
import { spOf } from './species'

export type FeedResult = 'ate' | 'partial' | 'refused' | 'unknown'
export const FEED_RESULTS: readonly FeedResult[] = ['ate', 'partial', 'refused', 'unknown']
export const FEED_RESULT_LABEL: Record<FeedResult, string> = {
  ate: '먹음',
  partial: '일부',
  refused: '거부',
  unknown: '확인 못함',
}

export type Feeding = {
  id: number
  animal_id: string
  fed_on: string
  result: FeedResult
  food: string
  amount: string
  note: string
}

export type FeedSummary = { last: Feeding | null; daysSince: number | null; refuseStreak: number; overdue: boolean }

// 연속 거부: 가장 최근 '먹음·일부' 이후의 '거부' 수 ('확인 못함'은 끊지도 세지도 않는다)
// 기록이 하나도 없으면 등록한 날(startOn)부터 주기를 센다 (서버의 하루 점검과 같은 기준)
export function feedSummary(list: Feeding[], everyDays: number | null, today: string, startOn?: string): FeedSummary {
  if (!list.length) {
    const overdue = everyDays != null && (!startOn || gap(startOn, today) > everyDays)
    return { last: null, daysSince: null, refuseStreak: 0, overdue }
  }
  const sorted = [...list].sort((a, b) => (a.fed_on === b.fed_on ? a.id - b.id : a.fed_on < b.fed_on ? -1 : 1))
  const last = sorted[sorted.length - 1]
  let refuseStreak = 0
  for (let i = sorted.length - 1; i >= 0; i--) {
    const r = sorted[i].result
    if (r === 'ate' || r === 'partial') break
    if (r === 'refused') refuseStreak++
  }
  const daysSince = gap(last.fed_on, today)
  return { last, daysSince, refuseStreak, overdue: everyDays != null && daysSince > everyDays }
}

// 한꺼번에 기록에 미리 적어 둘 먹이: 고른 개체(고르기 전에는 사육 중인 모두)와 같은 종에게 마지막으로 적은 먹이.
// 칸 하나로 여러 마리를 적으므로, 다른 종이 먹은 먹이가 들어가지 않게 종을 가린다. list는 날짜순
export function bulkLastFood(owned: { id: string; species: string }[], sel: ReadonlySet<string>, list: Feeding[]): string {
  const kinds = new Set(owned.filter((x) => !sel.size || sel.has(x.id)).map(spOf))
  const ids = new Set(owned.filter((x) => kinds.has(spOf(x))).map((x) => x.id))
  return list.findLast((r) => r.food && ids.has(r.animal_id))?.food ?? ''
}

// 거부 알림 기준 (서버 트리거와 같은 값)
export const REFUSE_ALERT = 3
