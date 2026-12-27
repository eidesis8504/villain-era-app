// 글을 읽을 때의 손질: media·attach는 서버가 모양을 확인하지 않는 칸이라, 이상한 값이 들어와도 목록과 글 화면이 깨지지 않게 고친다
import type { Attach, MediaItem, Post } from '../data/community'
import type { AdoptAnimal, Seller } from './adopt'
import { cleanToken } from './resume'

type Obj = Record<string, unknown>
const obj = (x: unknown): Obj | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : null)
const arr = (x: unknown, max: number): unknown[] => (Array.isArray(x) ? x.slice(0, max) : [])
const str = (x: unknown) => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '')
const strOrNull = (x: unknown) => str(x) || null
const num = (x: unknown) => (typeof x === 'number' && isFinite(x) ? x : 0)
const nums = (x: unknown) => arr(x, 100).filter((n): n is number => typeof n === 'number' && isFinite(n))

// 글쓴이가 올린 파일만 보여 준다 (남의 서버 주소를 넣은 글이 읽는 사람에게 그 주소를 열게 하지 못하도록)
const own = (path: unknown, author: string): path is string => typeof path === 'string' && path.startsWith(`${author}/`) && !path.includes('..')

function cleanMedia(x: unknown, author: string): MediaItem[] {
  return arr(x, 20).flatMap((v) => {
    const m = obj(v)
    if (!m || (m.t !== 'img' && m.t !== 'vid') || !own(m.path, author)) return []
    return [{ t: m.t, path: m.path, thumb: own(m.thumb, author) ? m.thumb : undefined, dur: num(m.dur) }]
  })
}

function cleanSeller(x: unknown): Seller {
  const s = obj(x)
  if (s?.type !== 'biz') return { type: 'person' }
  return { type: 'biz', name: str(s.name), rep: str(s.rep), brn: str(s.brn), tel: str(s.tel), permit: str(s.permit) }
}

function cleanAnimal(x: unknown): AdoptAnimal | null {
  const a = obj(x)
  if (!a) return null
  const photo = strOrNull(a.photo_path)
  return {
    code: str(a.code),
    name: str(a.name),
    species: str(a.species),
    sex: str(a.sex),
    morph: str(a.morph),
    hatch_date: strOrNull(a.hatch_date),
    photo_path: photo && !/^https?:/.test(photo) ? photo : null,
  }
}

function cleanAttach(x: unknown, author: string): Attach | null {
  const a = obj(x)
  if (!a) return null
  const label = str(a.label)
  switch (a.kind) {
    case 'weight':
      return { kind: 'weight', label, last: str(a.last), diff: str(a.diff), pts: nums(a.pts), count: num(a.count) }
    case 'clutch':
      return { kind: 'clutch', label, n: num(a.n), eggs: num(a.eggs), fert: num(a.fert), hatched: num(a.hatched), dead: num(a.dead) }
    case 'line':
      return { kind: 'line', label, sire: str(a.sire), dam: str(a.dam), coi: str(a.coi) }
    case 'health': {
      const vet = obj(a.vet)
      return {
        kind: 'health',
        label,
        weights: nums(a.weights),
        lastW: str(a.lastW),
        lastFed: strOrNull(a.lastFed),
        lastFedResult: strOrNull(a.lastFedResult),
        refuseStreak: num(a.refuseStreak),
        symptoms: arr(a.symptoms, 100).flatMap((v) => {
          const s = obj(v)
          return s ? [{ d: str(s.d), area: str(s.area), level: num(s.level), note: str(s.note) }] : []
        }),
        symptomsMore: num(a.symptomsMore),
        vet: vet && { d: str(vet.d), clinic: str(vet.clinic), diagnosis: str(vet.diagnosis) },
        photos: arr(a.photos, 20).filter((p) => own(p, author)),
      }
    }
    case 'adopt':
      return {
        kind: 'adopt',
        mode: a.mode === 'show' ? 'show' : 'sale',
        status: a.status === 'open' || a.status === 'hold' || a.status === 'done' ? a.status : null,
        price: str(a.price),
        region: str(a.region),
        seller: cleanSeller(a.seller),
        resume: cleanToken(str(a.resume)),
        animal: cleanAnimal(a.animal),
      }
    default:
      return null
  }
}

export function cleanPost(row: unknown): Post {
  const p = row as Post
  return { ...p, media: cleanMedia(p.media, p.author_id), attach: cleanAttach(p.attach, p.author_id) }
}

// 글을 지울 때 함께 지울 파일: 사진·동영상과 작은 사진, 상담 카드에 붙인 증상 사진
export const postFiles = (p: Pick<Post, 'media' | 'attach'>): string[] => [
  ...p.media.flatMap((m) => (m.thumb ? [m.path, m.thumb] : [m.path])),
  ...(p.attach?.kind === 'health' ? p.attach.photos : []),
]

// 방금 보낸 글이 이미 저장됐는지 확인할 때: 올린 파일 이름은 매번 새로 지으므로 첫 파일까지 같으면 같은 글이다
type Sent = { cat: string; title: string; body: string; media: MediaItem[] }
export const samePost = (a: Sent, b: Sent) =>
  a.cat === b.cat && a.title === b.title && a.body === b.body && a.media[0]?.path === b.media[0]?.path
