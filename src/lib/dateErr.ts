import { yd } from './date'

// 날짜 칸에서 저장을 막을 까닭 (없으면 빈 글자).
// 아이폰은 날짜 칸을 비우거나 min·max를 벗어난 날도 고를 수 있어 저장하기 전에 다시 본다
export function dateErr(d: string, today: string, min?: string) {
  if (!d) return '날짜를 골라 주세요'
  if (d > today) return '오늘까지의 날짜를 골라 주세요'
  if (min && d < min) return `${yd(min)}부터 고를 수 있어요`
  return ''
}
