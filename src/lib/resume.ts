// 분양 이력서(/r/<토큰>): 서버 함수 get_resume의 결과와 화면에 보여 줄 요약 계산
import type { AdoptAnimal } from './adopt'
import { gap } from './date'
import type { FeedResult } from './feeding'
import { round1 } from './format'

export type ResumeNode = { code: string; name: string; morph: string; species: string }
export type Resume = {
  animal: AdoptAnimal & { status: string }
  // hz: 등급 점수 (등급을 넣기 전에 만들어진 응답에는 없다)
  owner: { nickname: string | null; badge: string | null; since: string; hz?: number }
  // 날짜순. 건강 기록·급여량·메모는 서버가 넣지 않는다
  weights: { d: string; g: number }[]
  // 기록이 아주 많으면 weights에는 최근 것만 온다. 전체 횟수와 첫 측정은 따로 온다 (예전 서버 응답에는 없다)
  weight_count?: number
  weight_first?: { d: string; g: number } | null
  feedings: { d: string; r: FeedResult; f: string }[]
  sire: ResumeNode | null
  dam: ResumeNode | null
  shared_at: string
}

// 주소의 토큰: 영문 대문자·숫자 16자만 (소문자는 대문자로)
export function cleanToken(input: string | undefined): string | null {
  const t = (input ?? '').toUpperCase()
  return /^[A-Z0-9]{16}$/.test(t) ? t : null
}

export const resumePath = (token: string) => `/r/${token}`

// 체중 요약: 최근 값, 첫 측정 대비 변화, 그래프 점(최근 12개)
export function resumeWeight(ws: Resume['weights'], total?: number, first?: Resume['weight_first']) {
  if (!ws.length) return { count: 0, last: null, lastDay: null, gain: null, pts: [] as number[] }
  const last = ws[ws.length - 1]
  const count = total ?? ws.length
  return {
    count,
    last: last.g,
    lastDay: last.d,
    gain: count > 1 ? round1(last.g - (first ?? ws[0]).g) : null,
    pts: ws.slice(-12).map((w) => w.g),
  }
}

// 급여 요약(오늘 포함 최근 30일): 기록한 날 수, 먹음(일부 포함)·거부 횟수, 주로 먹은 먹이 3개(거부한 기록의 먹이는 빼고 많이 적힌 순)
export function resumeFeeding(fs: Resume['feedings'], today: string) {
  const recent = fs.filter((x) => gap(x.d, today) <= 29)
  const count = new Map<string, number>()
  for (const x of recent) if (x.f && x.r !== 'refused') count.set(x.f, (count.get(x.f) ?? 0) + 1)
  return {
    days: new Set(recent.map((x) => x.d)).size,
    ate: recent.filter((x) => x.r === 'ate' || x.r === 'partial').length,
    refused: recent.filter((x) => x.r === 'refused').length,
    foods: [...count.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name]) => name),
    lastDay: fs.length ? fs[fs.length - 1].d : null,
  }
}
