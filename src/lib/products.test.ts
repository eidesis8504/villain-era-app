import { describe, expect, it } from 'vitest'
import {
  bulkDefaultFood,
  defaultFood,
  firstFeedPath,
  getFoodPreset,
  presetFor,
  PRODUCTS,
  productOf,
  productSlugFromPath,
  setFoodPreset,
} from './products'
import type { Feeding } from './feeding'
import { SPECIES } from './species'

const SIG = '와구와구 Signature'
const STD = '와구와구 Standard'

describe('productOf', () => {
  it('주소의 제품 이름으로 찾는다', () => {
    expect(productOf('signature')?.food).toBe(SIG)
  })
  it('대소문자를 가리지 않는다', () => {
    expect(productOf('SIGNATURE')?.slug).toBe('signature')
  })
  it('없는 제품과 빈 값은 null', () => {
    expect(productOf('nope')).toBeNull()
    expect(productOf(undefined)).toBeNull()
    expect(productOf(null)).toBeNull()
    expect(productOf('')).toBeNull()
  })
  it('객체의 기본 속성 이름은 제품이 아니다', () => {
    expect(productOf('constructor')).toBeNull()
    expect(productOf('toString')).toBeNull()
  })
})

describe('productSlugFromPath', () => {
  it('/p/<제품> 주소에서 제품 이름을 꺼낸다', () => {
    expect(productSlugFromPath('/p/signature')).toBe('signature')
    expect(productSlugFromPath('/p/signature/')).toBe('signature')
  })
  it('다른 주소는 null', () => {
    expect(productSlugFromPath('/p/')).toBeNull()
    expect(productSlugFromPath('/animals/p/x')).toBeNull()
    expect(productSlugFromPath('/')).toBeNull()
    expect(productSlugFromPath('/p/a/b')).toBeNull()
  })
})

describe('PRODUCTS', () => {
  it('먹이 이름은 급여 기록 칸(30자)에 들어간다', () => {
    for (const p of Object.values(PRODUCTS)) expect(p.food.length).toBeLessThanOrEqual(30)
  })
  it('키와 slug가 같고 주소에 쓸 수 있는 글자다', () => {
    for (const [key, p] of Object.entries(PRODUCTS)) {
      expect(p.slug).toBe(key)
      expect(p.slug).toMatch(/^[a-z0-9-]+$/)
    }
  })
  it('급여 대상 종은 앱에 있는 종이다', () => {
    for (const p of Object.values(PRODUCTS)) for (const s of p.forSpecies) expect(SPECIES[s]).toBeDefined()
  })
})

describe('내 사료 기억', () => {
  const fake = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
  }
  it('기억한 값을 돌려준다', () => {
    const s = fake()
    setFoodPreset(SIG, s)
    expect(getFoodPreset(s)).toBe(SIG)
  })
  it('기억한 적이 없으면 빈 값', () => {
    expect(getFoodPreset(fake())).toBe('')
  })
  it('30자로 자른다', () => {
    const s = fake()
    setFoodPreset('가'.repeat(40), s)
    expect(getFoodPreset(s)).toBe('가'.repeat(30))
  })
  it('저장소가 오류를 내도 멈추지 않는다', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(getFoodPreset(broken)).toBe('')
    expect(() => setFoodPreset(SIG, broken)).not.toThrow()
  })
  it('저장소가 없어도 멈추지 않는다', () => {
    expect(getFoodPreset(null)).toBe('')
    expect(() => setFoodPreset(SIG, null)).not.toThrow()
  })
})

describe('defaultFood', () => {
  it('그 개체가 먹던 먹이가 먼저다', () => {
    expect(defaultFood('귀뚜라미', SIG)).toBe('귀뚜라미')
  })
  it('먹던 먹이가 없으면 내 사료', () => {
    expect(defaultFood('', SIG)).toBe(SIG)
  })
  it('둘 다 없으면 빈 값', () => {
    expect(defaultFood('', '')).toBe('')
  })
})

describe('presetFor (그 종에 쓸 수 있는 내 사료)', () => {
  it('제품 대상 종이면 내 사료를 그대로 쓴다', () => {
    expect(presetFor('크레스티드게코', SIG)).toBe(SIG)
    expect(presetFor('리키에너스', STD)).toBe(STD)
  })
  it('제품 대상이 아닌 종에는 내 사료를 쓰지 않는다', () => {
    expect(presetFor('테구', SIG)).toBe('')
  })
  it('제품 표에 없는 이름(예전 제품)은 쓰지 않는다', () => {
    expect(presetFor('크레스티드게코', '없어진 제품')).toBe('')
  })
  it('내 사료가 없으면 빈 값', () => {
    expect(presetFor('크레스티드게코', '')).toBe('')
  })
})

describe('bulkDefaultFood (한꺼번에 기록의 기본 먹이)', () => {
  const G1 = { id: 'g1', species: '크레스티드게코' }
  const G2 = { id: 'g2', species: '크레스티드게코' }
  const R1 = { id: 'r1', species: '리키에너스' }
  const T1 = { id: 't1', species: '테구' }
  const none = new Set<string>()
  // useFeedings가 주는 순서(날짜, id)대로
  const list = (...r: [string, string][]): Feeding[] =>
    r.map(([animal_id, food], i) => ({ id: i + 1, animal_id, fed_on: `2026-12-0${i + 1}`, result: 'ate', food, amount: '', note: '' }))

  it('고르기 전에는 사육 중인 개체에게 마지막으로 적은 먹이', () => {
    expect(bulkDefaultFood([G1, T1], none, list(['g1', '슈퍼푸드'], ['t1', '육류']), '')).toBe('육류')
  })
  it('같은 종끼리는 누구를 골라도 그 종에게 마지막으로 적은 먹이', () => {
    expect(bulkDefaultFood([G1, G2], new Set(['g1']), list(['g1', '귀뚜라미'], ['g2', '슈퍼푸드']), '')).toBe('슈퍼푸드')
  })
  it('종이 다르면 고른 종이 먹은 먹이', () => {
    const l = list(['g1', '슈퍼푸드'], ['t1', '육류'])
    expect(bulkDefaultFood([G1, T1], new Set(['g1']), l, '')).toBe('슈퍼푸드')
    expect(bulkDefaultFood([G1, T1], new Set(['t1']), l, '')).toBe('육류')
  })
  it('고른 종마다 먹이가 다르면 정하지 않는다', () => {
    expect(bulkDefaultFood([G1, T1], new Set(['g1', 't1']), list(['g1', '슈퍼푸드'], ['t1', '육류']), '')).toBeNull()
    expect(bulkDefaultFood([G1, T1], new Set(['g1', 't1']), list(['g1', '슈퍼푸드']), '')).toBeNull()
  })
  it('종이 달라도 마지막 먹이가 같으면 적어 둔다', () => {
    expect(bulkDefaultFood([G1, T1], new Set(['g1', 't1']), list(['g1', '귀뚜라미'], ['t1', '귀뚜라미']), '')).toBe('귀뚜라미')
  })
  it('고른 종에 적은 먹이가 없으면 다른 종의 먹이를 적지 않는다', () => {
    expect(bulkDefaultFood([G1, T1], new Set(['t1']), list(['g1', '슈퍼푸드']), '')).toBe('')
  })
  it('먹이를 비워 둔 기록은 건너뛴다', () => {
    expect(bulkDefaultFood([G1], none, list(['g1', '귀뚜라미'], ['g1', '']), '')).toBe('귀뚜라미')
  })
  it('사육 중이 아닌 개체의 기록은 보지 않는다', () => {
    expect(bulkDefaultFood([G1], none, list(['g1', '귀뚜라미'], ['sold', '슈퍼푸드']), '')).toBe('귀뚜라미')
  })
  it('적은 먹이가 내 사료보다 먼저다', () => {
    expect(bulkDefaultFood([G1], none, list(['g1', '귀뚜라미']), SIG)).toBe('귀뚜라미')
    expect(bulkDefaultFood([G1], new Set(['g1']), list(['g1', '귀뚜라미']), SIG)).toBe('귀뚜라미')
  })
  it('적은 먹이가 없으면 제품 대상 종에게만 내 사료를 적어 둔다', () => {
    expect(bulkDefaultFood([G1, R1], none, [], SIG)).toBe(SIG)
    expect(bulkDefaultFood([G1, T1], none, [], SIG)).toBeNull()
    expect(bulkDefaultFood([G1, T1], new Set(['g1']), [], SIG)).toBe(SIG)
    expect(bulkDefaultFood([G1, T1], new Set(['t1']), [], SIG)).toBe('')
  })
  it('개체가 없으면 빈 값', () => {
    expect(bulkDefaultFood([], none, [], SIG)).toBe('')
  })
})

describe('firstFeedPath (새 개체를 등록한 뒤 갈 곳)', () => {
  it('첫 개체이고 내 사료가 있으면 급여 기록을 바로 연다', () => {
    expect(firstFeedPath('abc', 0, SIG)).toBe('/animals/abc?feed=1')
  })
  it('이미 개체가 있었으면 개체 상세만', () => {
    expect(firstFeedPath('abc', 2, SIG)).toBe('/animals/abc')
  })
  it('내 사료가 없으면 개체 상세만', () => {
    expect(firstFeedPath('abc', 0, '')).toBe('/animals/abc')
  })
})
