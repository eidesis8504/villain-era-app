// 와구와구 제품 표: 제품 QR 시작 화면(/p/<slug>)과 급여 기록의 '내 사료'가 함께 쓴다.
// 문구는 표기사항(후면 표기사항 v2 · 시제품)을 그대로 옮긴 것이다. 판매용 표기사항이 확정되면 여기만 고친다.
// 새 제품을 더하면 scripts/make-product-qr.mjs의 목록에도 더한다.

import type { Feeding } from './feeding'
import { spOf } from './species'

export type Product = {
  slug: string
  name: string
  // 급여 기록의 먹이 이름 (feedings.food, 30자 이하)
  food: string
  // 표기사항: 사료의 명칭 및 형태 · 용도 (없으면 '')
  form: string
  // 표기사항: 급여 가능 종 (없으면 '')
  species: string
  // 이 제품을 '내 사료'로 쓸 수 있는 종 (species.ts의 이름)
  forSpecies: string[]
  // 급여 방법. 문구가 확정되기 전에는 비워 둔다 (화면에서 칸을 숨긴다)
  guide: string[]
  // 표기사항: 주의사항 및 보관방법
  cautions: string[]
}

const GECKOS = ['크레스티드게코', '가고일게코', '리키에너스']

export const PRODUCTS: Record<string, Product> = {
  signature: {
    slug: 'signature',
    name: '와구와구 Signature',
    food: '와구와구 Signature',
    form: '애완파충류/분말 · 전 연령',
    species: '크레스티드게코/가고일게코/리키에너스 등 도마뱀붙이류',
    forSpecies: GECKOS,
    guide: [],
    cautions: [
      '본 제품은 지정된 종에게만 급여하시길 바랍니다.',
      '개봉 전 제품은 직사광선을 피해 서늘하고 건조한 곳에 보관하시길 바랍니다.',
      '개봉된 제품은 냉장 보관하시길 바라며, 소비기한이 지난 제품은 폐기하시길 바랍니다.',
      '제품 개봉 후 가급적 빠른 시일 내 소비하시길 바랍니다.',
      '급여 중인 사료는 이물질 혼입/변질 방지를 위해 밀폐하여 보관하시길 바랍니다.',
      '어린이나 반려동물의 손이 닿지 않는 장소에 보관하시길 바랍니다.',
      '본 제품을 급여 후 구토, 설사 등 이상 증상이 나타날 경우 급여를 중단하시길 바랍니다.',
    ],
  },
  // 표기사항 자료가 아직 없어 이름만 둔다
  standard: {
    slug: 'standard',
    name: '와구와구 Standard',
    food: '와구와구 Standard',
    form: '',
    species: '',
    forSpecies: GECKOS,
    guide: [],
    cautions: [],
  },
}

export function productOf(slug: string | null | undefined): Product | null {
  const key = (slug ?? '').toLowerCase()
  return Object.prototype.hasOwnProperty.call(PRODUCTS, key) ? PRODUCTS[key] : null
}

export function productSlugFromPath(pathname: string): string | null {
  return /^\/p\/([^/]+)\/?$/.exec(pathname)?.[1] ?? null
}

// '내 사료': 제품 QR로 시작한 기기가 기억하는 먹이 이름 (이 기기에만 저장)
const KEY = 've-food'
const MAX = 30

function local(): Storage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

export function getFoodPreset(store: Pick<Storage, 'getItem'> | null = local()): string {
  try {
    return (store?.getItem(KEY) ?? '').slice(0, MAX)
  } catch {
    return ''
  }
}

export function setFoodPreset(food: string, store: Pick<Storage, 'setItem'> | null = local()): void {
  try {
    store?.setItem(KEY, food.slice(0, MAX))
  } catch {
    /* 저장소를 쓸 수 없는 브라우저 */
  }
}

// 그 종에 쓸 수 있는 내 사료: 제품 표에 있고 그 종이 급여 대상일 때만 (다른 종의 기본 먹이로 들어가지 않게)
export function presetFor(species: string, preset: string): string {
  return Object.values(PRODUCTS).some((p) => p.food === preset && p.forSpecies.includes(species)) ? preset : ''
}

// 급여 기록의 기본 먹이: 그 개체가 먹던 먹이가 먼저, 없으면 내 사료
export const defaultFood = (last: string, preset: string) => last || preset

// 한꺼번에 기록의 기본 먹이. 칸 하나로 여러 마리를 적으므로, 고른 종마다 기본 먹이를 찾아 모두 같을 때만 적어 두고 다르면 null(비워 둔다).
// 테구의 먹이가 게코 기록에 들어가면 다음 기본값과 분양 이력서까지 틀어지기 때문이다.
// 고르기 전에는 사육 중인 개체에게 마지막으로 적은 먹이를 보여 준다. list는 날짜순
export function bulkDefaultFood(
  owned: { id: string; species: string }[],
  sel: ReadonlySet<string>,
  list: Feeding[],
  preset: string,
): string | null {
  const last = (xs: { id: string }[]) => {
    const ids = new Set(xs.map((x) => x.id))
    return list.findLast((r) => r.food && ids.has(r.animal_id))?.food ?? ''
  }
  const latest = last(owned)
  if (!sel.size && latest) return latest
  const kinds = new Set(owned.filter((x) => !sel.size || sel.has(x.id)).map(spOf))
  const foods = new Set([...kinds].map((sp) => defaultFood(last(owned.filter((x) => spOf(x) === sp)), presetFor(sp, preset))))
  return foods.size > 1 ? null : ([...foods][0] ?? '')
}

// 새 개체를 등록한 뒤 갈 곳: 첫 개체이고 내 사료가 있으면 급여 기록을 바로 연다
export function firstFeedPath(animalId: string, ownedBefore: number, preset: string): string {
  return `/animals/${animalId}${ownedBefore === 0 && preset ? '?feed=1' : ''}`
}
