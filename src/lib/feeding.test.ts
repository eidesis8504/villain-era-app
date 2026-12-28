import { describe, expect, it } from 'vitest'
import { bulkLastFood, feedSummary, type Feeding, type FeedResult } from './feeding'

let seq = 0
const f = (fed_on: string, result: FeedResult): Feeding => ({ id: ++seq, animal_id: 'a', fed_on, result, food: '', amount: '', note: '' })

describe('feedSummary', () => {
  it('기록이 없으면 주기가 있을 때만 확인 필요', () => {
    expect(feedSummary([], 2, '2026-11-19')).toEqual({ last: null, daysSince: null, refuseStreak: 0, overdue: true })
    expect(feedSummary([], null, '2026-11-19').overdue).toBe(false)
  })
  it('기록이 없으면 등록한 날부터 주기를 센다', () => {
    expect(feedSummary([], 3, '2026-11-19', '2026-11-19').overdue).toBe(false)
    expect(feedSummary([], 3, '2026-11-19', '2026-11-16').overdue).toBe(false)
    expect(feedSummary([], 3, '2026-11-19', '2026-11-15').overdue).toBe(true)
    expect(feedSummary([], null, '2026-11-19', '2026-01-01').overdue).toBe(false)
  })
  it('마지막 먹음·일부 이후의 거부만 센다 (확인 못함은 끊지도 세지도 않음)', () => {
    const list = [f('2026-11-18', 'refused'), f('2026-11-10', 'ate'), f('2026-11-14', 'unknown'), f('2026-11-12', 'refused'), f('2026-11-16', 'refused')]
    const s = feedSummary(list, 2, '2026-11-19')
    expect(s.refuseStreak).toBe(3)
    expect(s.daysSince).toBe(1)
    expect(s.overdue).toBe(false)
    expect(s.last?.fed_on).toBe('2026-11-18')
  })
  it('일부 먹음도 연속 거부를 끊는다', () => {
    expect(feedSummary([f('2026-11-01', 'refused'), f('2026-11-02', 'partial'), f('2026-11-03', 'refused')], null, '2026-11-04').refuseStreak).toBe(1)
  })
  it('월말·윤년 경계에서 날짜를 정확히 센다', () => {
    expect(feedSummary([f('2026-10-31', 'ate')], 2, '2026-11-01').daysSince).toBe(1)
    expect(feedSummary([f('2028-02-28', 'ate')], 2, '2028-03-01').daysSince).toBe(2)
  })
  it('주기를 넘기면 확인 필요', () => {
    expect(feedSummary([f('2026-11-15', 'ate')], 2, '2026-11-19').overdue).toBe(true)
    expect(feedSummary([f('2026-11-17', 'ate')], 2, '2026-11-19').overdue).toBe(false)
  })
})

describe('bulkLastFood (한꺼번에 기록에 미리 적어 둘 먹이)', () => {
  const G1 = { id: 'g1', species: '크레스티드게코' }
  const G2 = { id: 'g2', species: '크레스티드게코' }
  const T1 = { id: 't1', species: '테구' }
  const none = new Set<string>()
  // useFeedings가 주는 순서(날짜, id)대로
  const list = (...r: [string, string][]): Feeding[] =>
    r.map(([animal_id, food], i) => ({ id: i + 1, animal_id, fed_on: `2026-12-0${i + 1}`, result: 'ate', food, amount: '', note: '' }))

  it('고르기 전에는 사육 중인 모두에게 마지막으로 적은 먹이', () => {
    expect(bulkLastFood([G1, G2], none, list(['g1', '귀뚜라미'], ['g2', '슈퍼푸드']))).toBe('슈퍼푸드')
  })
  it('같은 종끼리는 누구를 골라도 바뀌지 않는다', () => {
    expect(bulkLastFood([G1, G2], new Set(['g1']), list(['g1', '귀뚜라미'], ['g2', '슈퍼푸드']))).toBe('슈퍼푸드')
  })
  it('종이 다르면 고른 개체와 같은 종이 먹은 먹이를 쓴다', () => {
    const l = list(['g1', '슈퍼푸드'], ['t1', '육류'])
    expect(bulkLastFood([G1, T1], new Set(['g1']), l)).toBe('슈퍼푸드')
    expect(bulkLastFood([G1, T1], new Set(['t1']), l)).toBe('육류')
  })
  it('고른 종에 적은 먹이가 없으면 다른 종의 먹이를 적지 않는다', () => {
    expect(bulkLastFood([G1, T1], new Set(['t1']), list(['g1', '슈퍼푸드']))).toBe('')
  })
  it('먹이를 비워 둔 기록은 건너뛴다', () => {
    expect(bulkLastFood([G1], none, list(['g1', '귀뚜라미'], ['g1', '']))).toBe('귀뚜라미')
  })
  it('사육 중이 아닌 개체의 기록은 보지 않는다', () => {
    expect(bulkLastFood([G1], none, list(['g1', '귀뚜라미'], ['sold', '슈퍼푸드']))).toBe('귀뚜라미')
  })
})
