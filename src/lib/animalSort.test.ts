import { describe, expect, it } from 'vitest'
import { sortAnimals, type Sort } from './animalSort'

const A = (id: string, name: string, created_at: string) => ({ id, name, code: 'VE-' + id, created_at })
const list = [A('3', '하늘', '2026-01-03'), A('2', '', '2026-01-04'), A('1', '가을', '2026-01-01'), A('4', '나비', '2026-01-02')]
const fed: Record<string, string> = { 1: '2026-12-20', 3: '2026-12-25', 4: '2026-12-01' }
const by = (s: Sort) => sortAnimals(list, s, (id) => fed[id] ?? null).map((a) => a.id)

describe('sortAnimals', () => {
  it('이름순: 이름 없는 개체는 맨 뒤', () => expect(by('name')).toEqual(['1', '4', '3', '2']))
  it('이름순: 번호가 붙은 이름은 수의 크기대로', () => {
    const n = ['애기10', '애기2', '애기1'].map((x) => A(x, x, ''))
    expect(sortAnimals(n, 'name', () => null).map((a) => a.name)).toEqual(['애기1', '애기2', '애기10'])
  })
  it('최근 등록순', () => expect(by('new')).toEqual(['2', '3', '4', '1']))
  it('급여 오래된 순: 기록이 없는 개체가 맨 앞', () => expect(by('fed')).toEqual(['2', '4', '1', '3']))
  it('원래 목록은 그대로 둔다', () => {
    by('new')
    expect(list[0].id).toBe('3')
  })
})
