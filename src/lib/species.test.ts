import { describe, expect, it } from 'vitest'
import { incubationRange, layExpected } from './breeding'
import { presetFor } from './products'
import { SPECIES, SPECIES_NAMES } from './species'

describe('종 목록', () => {
  it('등록할 수 있는 종과 보이는 순서', () => {
    expect(SPECIES_NAMES).toEqual(['크레스티드게코', '가고일게코', '리키에너스', '테구'])
  })
  it('모든 종의 기본값은 화면과 DB가 받는 모양이다', () => {
    for (const [name, s] of Object.entries(SPECIES)) {
      expect(name.length).toBeLessThanOrEqual(30)
      expect(s.eggsDef).toBeLessThanOrEqual(s.eggsMax)
      expect(new Set(s.morphs).size).toBe(s.morphs.length)
      for (const m of [s.morphDef, ...s.morphs]) expect(m.length).toBeLessThanOrEqual(60)
      const bands = s.breed.incubation
      expect(bands.at(-1)!.maxTemp).toBe(40)
      bands.forEach((b, i) => {
        expect(b.days[0]).toBeLessThan(b.days[1])
        if (i) {
          expect(b.maxTemp).toBeGreaterThan(bands[i - 1].maxTemp)
          expect(b.days[0]).toBeLessThanOrEqual(bands[i - 1].days[0])
          expect(b.days[1]).toBeLessThanOrEqual(bands[i - 1].days[1])
        }
      })
    }
  })
})

describe('가고일게코', () => {
  it('부화 예정일은 가고일게코 구간으로 센다 (크레스티드게코보다 길다)', () => {
    expect(incubationRange('가고일게코', 21.9, '2026-11-01')).toEqual({ from: '2027-01-30', to: '2027-03-11' })
    expect(incubationRange('가고일게코', 24, '2026-11-01')).toEqual({ from: '2027-01-20', to: '2027-02-09' })
    expect(incubationRange('가고일게코', 24.4, '2026-11-01')).toEqual({ from: '2027-01-20', to: '2027-02-09' })
    expect(incubationRange('가고일게코', 24.5, '2026-11-01')).toEqual({ from: '2026-12-31', to: '2027-01-30' })
    expect(incubationRange('가고일게코', 27.5, '2026-11-01')).toEqual({ from: '2026-12-21', to: '2027-01-10' })
  })
  it('산란 예정일은 그라비드 확인 14일 뒤', () => {
    expect(layExpected('가고일게코', '2026-12-25')).toBe('2027-01-08')
  })
  it('120g이 넘는 큰 개체도 체중을 적을 수 있고, 소수점을 빠뜨린 650은 막는다', () => {
    expect(SPECIES['가고일게코'].wMax).toBeGreaterThan(140)
    expect(SPECIES['가고일게코'].wMax).toBeLessThan(650)
  })
  it('제품 QR로 기억한 사료를 쓸 수 있다', () => {
    expect(presetFor('가고일게코', '와구와구 Signature')).toBe('와구와구 Signature')
  })
})
