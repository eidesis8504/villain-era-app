import { describe, expect, it } from 'vitest'
import { cleanPost, postFiles, samePost } from './post'

const row = (over: object) => ({ id: 'p1', author_id: 'u1', cat: '자유', title: '제목', body: '', media: [], attach: null, ...over })
const img = { t: 'img', path: 'u1/a/1.jpg', thumb: 'u1/a/2.jpg', dur: 0 }

describe('cleanPost', () => {
  it('제대로 된 글은 그대로 둔다', () => {
    const attach = { kind: 'weight', label: '두부', last: '4.6 g', diff: '+1.2 g', pts: [2.1, 3.4], count: 2 }
    const p = cleanPost(row({ media: [img], attach }))
    expect(p.media).toEqual([img])
    expect(p.attach).toEqual(attach)
  })
  it('빈 값이나 모양이 다른 첨부 파일은 버린다', () => {
    expect(cleanPost(row({ media: [null, 3, 'x', [], {}, { t: 'exe', path: 'u1/a' }, { t: 'img' }, img] })).media).toEqual([img])
    expect(cleanPost(row({ media: null })).media).toEqual([])
  })
  it('다른 서버나 다른 사람의 파일 주소는 버린다', () => {
    const media = [{ t: 'img', path: 'https://evil.test/a.jpg' }, { t: 'img', path: 'u2/a.jpg' }, { t: 'img', path: 'u1/../u2/a.jpg' }]
    expect(cleanPost(row({ media })).media).toEqual([])
    expect(cleanPost(row({ media: [{ ...img, thumb: 'https://evil.test/t.jpg' }] })).media[0].thumb).toBeUndefined()
  })
  it('값이 빠진 기록 첨부는 빈 값으로 채운다', () => {
    expect(cleanPost(row({ attach: { kind: 'weight' } })).attach).toEqual({ kind: 'weight', label: '', last: '', diff: '', pts: [], count: 0 })
    expect(cleanPost(row({ attach: { kind: 'line', sire: { x: 1 } } })).attach).toMatchObject({ sire: '', dam: '' })
    const h = cleanPost(row({ attach: { kind: 'health', symptoms: [null, { area: '탈피' }], vet: 3, photos: ['u1/s.jpg', 'https://evil.test/s.jpg', 5] } })).attach
    expect(h).toMatchObject({ weights: [], symptoms: [{ area: '탈피', note: '' }], symptomsMore: 0, vet: null, photos: ['u1/s.jpg'] })
    expect(cleanPost(row({ attach: { kind: 'health', symptomsMore: 3 } })).attach).toMatchObject({ symptoms: [], symptomsMore: 3 })
  })
  it('알 수 없는 첨부는 없는 것으로 본다', () => {
    for (const attach of [3, 'x', [], {}, { kind: 'zzz' }]) expect(cleanPost(row({ attach })).attach).toBeNull()
  })
  it('분양 카드의 빠진 값도 채운다', () => {
    expect(cleanPost(row({ attach: { kind: 'adopt' } })).attach).toEqual({
      kind: 'adopt', mode: 'sale', status: null, price: '', region: '', seller: { type: 'person' }, resume: null, animal: null,
    })
  })
  it('숫자가 아주 많아도 그래프가 멈추지 않게 자른다', () => {
    const p = cleanPost(row({ attach: { kind: 'weight', pts: Array.from({ length: 300_000 }, () => 1) } }))
    expect(p.attach?.kind === 'weight' && p.attach.pts.length).toBe(100)
  })
})

describe('postFiles', () => {
  it('사진과 작은 사진, 상담 카드의 증상 사진을 모두 모은다', () => {
    const p = cleanPost(row({ media: [img, { t: 'vid', path: 'u1/v.mp4' }], attach: { kind: 'health', photos: ['u1/s1.jpg', 'u1/s2.jpg'] } }))
    expect(postFiles(p)).toEqual(['u1/a/1.jpg', 'u1/a/2.jpg', 'u1/v.mp4', 'u1/s1.jpg', 'u1/s2.jpg'])
  })
})

describe('samePost', () => {
  const p = cleanPost(row({ media: [img] }))
  it('글과 첫 파일이 같으면 같은 글', () => {
    expect(samePost(p, { ...p })).toBe(true)
    expect(samePost({ ...p, media: [] }, { ...p, media: [] })).toBe(true)
  })
  it('파일이나 내용이 다르면 다른 글', () => {
    expect(samePost(p, { ...p, media: [{ t: 'img', path: 'u1/b/1.jpg' }] })).toBe(false)
    expect(samePost(p, { ...p, media: [] })).toBe(false)
    expect(samePost(p, { ...p, body: '다름' })).toBe(false)
  })
})
