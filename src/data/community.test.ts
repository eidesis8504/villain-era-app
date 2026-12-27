import { beforeEach, describe, expect, it, vi } from 'vitest'

// 서버 대신 정해 둔 답을 차례로 돌려준다
const { answers } = vi.hoisted(() => ({ answers: [] as { data: unknown; error: unknown }[] }))
vi.mock('../lib/supabase', () => {
  const q: Record<string, unknown> = {}
  for (const m of ['insert', 'select', 'single', 'eq', 'order', 'limit']) q[m] = () => q
  q.then = (ok: (v: unknown) => void) => ok(answers.shift())
  return { supabase: { from: () => q } }
})
vi.mock('../app/auth', () => ({ useAuth: () => ({ uid: 'u1' }) }))
import { createPost, PostUnsure } from './community'

const lost = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } }
const post = { cat: '자유', title: '제목', body: '본문', attach: null, media: [{ t: 'img' as const, path: 'u1/f/1.jpg' }] }

describe('createPost', () => {
  beforeEach(() => void (answers.length = 0))

  it('저장되면 글 ID를 돌려준다', async () => {
    answers.push({ data: { id: 'p1' }, error: null })
    expect(await createPost('u1', post)).toBe('p1')
  })
  it('답을 못 받았어도 저장돼 있으면 그 글로 이어 간다', async () => {
    answers.push(lost, { data: [{ ...post, id: 'p2', author_id: 'u1' }], error: null })
    expect(await createPost('u1', post)).toBe('p2')
  })
  it('답을 못 받았고 저장되지 않았으면 원래 오류를 던진다', async () => {
    answers.push(lost, { data: [{ ...post, id: 'p0', author_id: 'u1', media: [] }], error: null })
    await expect(createPost('u1', post)).rejects.toBe(lost.error)
  })
  it('저장됐는지 확인할 수 없으면 PostUnsure를 던진다', async () => {
    answers.push(lost, lost)
    await expect(createPost('u1', post)).rejects.toBeInstanceOf(PostUnsure)
  })
  it('서버가 거절한 글은 다시 찾지 않는다', async () => {
    const no = { data: null, error: { message: '사용할 수 없는 표현이 들어 있어요', code: 'P0001' } }
    answers.push(no)
    await expect(createPost('u1', post)).rejects.toBe(no.error)
    expect(answers).toHaveLength(0)
  })
})
