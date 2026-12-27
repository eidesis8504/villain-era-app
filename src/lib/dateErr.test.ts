import { describe, expect, it } from 'vitest'
import { dateErr } from './dateErr'

describe('dateErr', () => {
  it('비었거나 미래인 날짜는 까닭을 돌려준다', () => {
    expect(dateErr('', '2026-12-27')).toBe('날짜를 골라 주세요')
    expect(dateErr('2026-12-28', '2026-12-27')).toBe('오늘까지의 날짜를 골라 주세요')
    expect(dateErr('2026-12-27', '2026-12-27')).toBe('')
  })
  it('가장 이른 날짜보다 앞서면 까닭을 돌려준다', () => {
    expect(dateErr('2026-10-04', '2026-12-27', '2026-10-05')).toBe('26.10.05부터 고를 수 있어요')
    expect(dateErr('2026-10-05', '2026-12-27', '2026-10-05')).toBe('')
  })
})
