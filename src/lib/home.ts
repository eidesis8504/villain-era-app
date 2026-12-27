// 홈 화면의 글귀 규칙
import { dow } from './date'
import { REFUSE_ALERT, type FeedSummary } from './feeding'

// 맨 위 큰 제목: 오늘 할 일이 얼마나 남았는지 한 줄로
export function homeHeadline(total: number, done: number): string {
  if (total <= 0) return '오늘 예정된 할 일이 없어요'
  if (done >= total) return '오늘 할 일을 모두 마쳤어요'
  if (done <= 0) return `오늘 할 일이 ${total}개 있어요`
  return `오늘 할 일 ${total}개 중 ${done}개를 마쳤어요`
}

// 이름 여러 개를 한 줄로: max개까지 보여 주고 나머지는 '외 N마리'
export function namesLine(names: string[], max = 3): string {
  if (!names.length) return ''
  const head = names.slice(0, max).join(' · ')
  return names.length > max ? `${head} 외 ${names.length - max}마리` : head
}

// '2026-11-28' → '11월 28일 토요일'
export function dayLabel(T: string): string {
  const [, m, d] = T.split('-').map(Number)
  return `${m}월 ${d}일 ${'일월화수목금토'[dow(T)]}요일`
}

// 맨 위 큰 제목: 챙길 아이와 남은 할 일을 한 번에 말한다
export function homeSummary(care: number, total: number, done: number): string {
  const left = total - done
  if (care > 0) return left > 0 ? `챙길 아이 ${care}마리, 할 일 ${left}개가 남았어요` : `챙길 아이가 ${care}마리 있어요`
  if (total <= 0) return '오늘은 챙길 일이 없어요'
  return homeHeadline(total, done)
}

// 급여를 확인해야 하는 까닭 한 줄
export function feedReason(s: FeedSummary): string {
  if (s.refuseStreak >= REFUSE_ALERT) return `${s.refuseStreak}번 이어서 먹지 않았어요`
  return s.daysSince === null ? '급여 기록이 없어요' : `급여한 지 ${s.daysSince}일 지났어요`
}

// 남은 날: 3 → 'D-3', 0 → '오늘', -2 → '2일 지남'
export const dDay = (d: number) => (d > 0 ? `D-${d}` : d === 0 ? '오늘' : `${-d}일 지남`)
