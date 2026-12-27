import { describe, expect, it } from 'vitest'
import { dayLabel, dDay, feedReason, homeHeadline, homeSummary, namesLine } from './home'

describe('homeHeadline', () => {
  it('할 일이 없으면 안내', () => expect(homeHeadline(0, 0)).toBe('오늘 예정된 할 일이 없어요'))
  it('모두 마치면', () => expect(homeHeadline(3, 3)).toBe('오늘 할 일을 모두 마쳤어요'))
  it('남아 있으면 개수', () => expect(homeHeadline(3, 1)).toBe('오늘 할 일 3개 중 1개를 마쳤어요'))
  it('하나도 안 했으면', () => expect(homeHeadline(3, 0)).toBe('오늘 할 일이 3개 있어요'))
})
describe('namesLine', () => {
  it('세 개까지는 모두', () => expect(namesLine(['릴리', '모카', '보리'])).toBe('릴리 · 모카 · 보리'))
  it('넘으면 외 N마리', () => expect(namesLine(['릴리', '모카', '보리', '콩', '밤'])).toBe('릴리 · 모카 · 보리 외 2마리'))
  it('없으면 빈 글자', () => expect(namesLine([])).toBe(''))
})
describe('homeSummary', () => {
  it('챙길 아이와 남은 할 일을 함께 말한다', () => expect(homeSummary(2, 4, 1)).toBe('챙길 아이 2마리, 할 일 3개가 남았어요'))
  it('할 일을 마쳤으면 챙길 아이만', () => expect(homeSummary(2, 4, 4)).toBe('챙길 아이가 2마리 있어요'))
  it('챙길 아이가 없으면 할 일만', () => expect(homeSummary(0, 3, 1)).toBe('오늘 할 일 3개 중 1개를 마쳤어요'))
  it('둘 다 없으면', () => expect(homeSummary(0, 0, 0)).toBe('오늘은 챙길 일이 없어요'))
})
describe('feedReason', () => {
  const s = { last: null, daysSince: null, refuseStreak: 0, overdue: false }
  it('연속 거부가 먼저', () => expect(feedReason({ ...s, daysSince: 5, refuseStreak: 3, overdue: true })).toBe('3번 이어서 먹지 않았어요'))
  it('지난 날', () => expect(feedReason({ ...s, daysSince: 5, overdue: true })).toBe('급여한 지 5일 지났어요'))
  it('기록 없음', () => expect(feedReason({ ...s, overdue: true })).toBe('급여 기록이 없어요'))
})
describe('dDay', () => {
  it('남음 · 오늘 · 지남', () => expect([dDay(3), dDay(0), dDay(-2)]).toEqual(['D-3', '오늘', '2일 지남']))
})
describe('dayLabel', () => {
  it('월·일·요일로 적는다', () => {
    expect(dayLabel('2026-11-28')).toBe('11월 28일 토요일')
    expect(dayLabel('2026-01-05')).toBe('1월 5일 월요일')
  })
})
