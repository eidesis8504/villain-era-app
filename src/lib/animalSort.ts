// 개체 목록의 정렬
export type Sort = 'name' | 'new' | 'fed'
export const SORTS: readonly (readonly [Sort, string])[] = [
  ['name', '이름순'],
  ['new', '최근 등록순'],
  ['fed', '급여 오래된 순'],
]

type A = { id: string; name: string; code: string; created_at: string }

// 이름이 없는 개체는 이름순의 맨 뒤에 ID순으로 둔다. 급여 기록이 없는 개체는 급여 순의 맨 앞에 온다
export function sortAnimals<T extends A>(list: T[], sort: Sort, lastFed: (id: string) => string | null): T[] {
  const byName = (a: T, b: T) => Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name, 'ko', { numeric: true }) || (a.code < b.code ? -1 : 1)
  if (sort === 'new') return [...list].sort((a, b) => (a.created_at === b.created_at ? byName(a, b) : a.created_at < b.created_at ? 1 : -1))
  if (sort === 'fed') return [...list].sort((a, b) => (lastFed(a.id) ?? '').localeCompare(lastFed(b.id) ?? '') || byName(a, b))
  return [...list].sort(byName)
}
