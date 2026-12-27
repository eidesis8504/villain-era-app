// 할 일 반복 규칙 (프로토타입 todosOn / ruleLbl / alarmLbl)
import { addD, dow, yd } from './date'

export type TodoLike = {
  id: string
  title: string
  time_of_day: string
  mode: string
  days: number[]
  once_date: string | null
  alarm_minutes: number
  tag: string
}

export const hhmm = (t: string) => t.slice(0, 5)

export function todosOn<T extends TodoLike>(todos: T[], day: string): T[] {
  const d = dow(day)
  return todos
    .filter((t) => (t.mode === 'once' ? t.once_date === day : t.days.includes(d)))
    .sort((a, b) => (a.time_of_day < b.time_of_day ? -1 : a.time_of_day > b.time_of_day ? 1 : 0))
}

// 날짜가 지난 '한 번' 할 일
export const isPastOnce = (t: TodoLike, T: string) => t.mode === 'once' && !!t.once_date && t.once_date < T

// 한 번만 하는 할 일의 알림 시각이 이미 지나 알림이 오지 않는지 (서버는 15분까지는 늦게라도 보낸다)
export function alarmMissed(t: TodoLike, now = new Date()): boolean {
  if (t.mode !== 'once' || !t.once_date || !t.alarm_minutes) return false
  const at = new Date(`${t.once_date}T${hhmm(t.time_of_day)}:00`).getTime() - t.alarm_minutes * 60_000
  return at <= now.getTime() - 15 * 60_000
}

export function ruleLbl(t: TodoLike, T: string) {
  if (t.mode === 'once') {
    return t.once_date === T ? '오늘 한 번' : t.once_date === addD(T, 1) ? '내일 한 번' : yd(t.once_date) + ' 한 번'
  }
  const d = [...t.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
  if (d.length === 7) return '매일'
  const k = d.join()
  if (k === '1,2,3,4,5') return '평일'
  if (k === '6,0') return '주말'
  return '매주 ' + d.map((x) => '일월화수목금토'[x]).join('·')
}

export function alarmLbl(a: number) {
  return a === 10 ? '10분 전 알림' : a === 30 ? '30분 전 알림' : a === 1440 ? '1일 전 알림' : '알림 없음'
}

export const TODO_TAGS = ['급여', '분무', '청소', '체중', '점검', '기타'] as const
