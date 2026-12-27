import { describe, expect, it } from 'vitest'
import { videoType, withoutLocation } from './video'

const enc = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const u32 = (n: number) => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255)
const join = (...p: Uint8Array[]) => Uint8Array.from(p.flatMap((x) => [...x]))
const box = (type: string | Uint8Array, ...body: Uint8Array[]) => {
  const c = join(...body)
  return join(u32(c.length + 8), typeof type === 'string' ? enc(type) : type, c)
}
const GPS = '+37.5503+126.9145+012.3/'
const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer())
const str = (b: Uint8Array) => String.fromCharCode(...b)
const clean = async (b: Uint8Array<ArrayBuffer>, type = 'video/mp4') => bytes(await withoutLocation(new Blob([b]), type))

const ftyp = box('ftyp', enc('isom'), u32(0))
const mdat = box('mdat', enc(`frames ${GPS} frames`))
const mvhd = box('mvhd', enc('header'))
const xyz = box('\u00a9xyz', Uint8Array.of(0, GPS.length, 0x15, 0xc7), enc(GPS))

describe('withoutLocation', () => {
  it('안드로이드: udta의 ©xyz를 지우고 나머지 바이트는 그대로 둔다', async () => {
    const src = join(ftyp, box('moov', mvhd, box('udta', box('name', enc('clip')), xyz)), mdat)
    const out = await clean(src)
    expect(out.length).toBe(src.length)
    const at = str(src).indexOf('\u00a9xyz')
    expect(str(out).slice(at, at + 4)).toBe('free')
    expect([...out.subarray(at + 4, at - 4 + xyz.length)].every((x) => x === 0)).toBe(true)
    // ©xyz 상자 밖은 한 바이트도 바뀌지 않는다
    expect(out.subarray(0, at)).toEqual(src.subarray(0, at))
    expect(out.subarray(at - 4 + xyz.length)).toEqual(src.subarray(at - 4 + xyz.length))
  })

  const apple = (metaHead: Uint8Array) => {
    const key = (s: string) => box('mdta', enc(s))
    const item = (n: number, s: string) => box(u32(n), box('data', u32(1), u32(0), enc(s)))
    const keys = box('keys', u32(0), u32(3), key('com.apple.quicktime.make'), key('com.apple.quicktime.location.ISO6709'), key('com.apple.quicktime.location.accuracy.horizontal'))
    const ilst = box('ilst', item(1, 'Apple'), item(2, GPS), item(3, '14.2'))
    return join(ftyp, mdat, box('moov', mvhd, box('meta', metaHead, box('hdlr', enc('mdta')), keys, ilst)))
  }
  it.each([
    ['QuickTime meta', new Uint8Array()],
    ['MP4 meta', u32(0)],
  ])('아이폰: 위치 값만 빈칸으로 바꾼다 (%s)', async (_, head) => {
    const src = apple(head)
    const out = await clean(src, 'video/quicktime')
    expect(out.length).toBe(src.length)
    const moov = str(out).slice(ftyp.length + mdat.length)
    expect(moov).not.toContain('37.55')
    expect(moov).not.toContain('14.2')
    expect(moov).toContain('Apple')
    expect(str(out).length - str(out).replaceAll(' ', '').length).toBe(str(src).length - str(src).replaceAll(' ', '').length + GPS.length + 4)
  })

  it('트랙 안의 udta, 3GPP loci, XMP도 지운다', async () => {
    const uuid = Uint8Array.from('be7acfcb97a942e89c71999491e3afac'.match(/../g)!, (h) => parseInt(h, 16))
    const src = join(ftyp, box('moov', box('trak', box('udta', box('loci', enc('37.5503')))), box('udta', box('XMP_', enc('37.5503')))), box('uuid', uuid, enc('37.5503')))
    expect(str(await clean(src))).not.toContain('37.55')
  })

  it('위치가 없으면 바이트가 그대로이고, 형식 이름은 넘긴 값이 된다', async () => {
    const src = join(ftyp, box('moov', mvhd), mdat)
    expect(await clean(src)).toEqual(src)
    expect((await withoutLocation(new Blob([src]), 'video/mp4')).type).toBe('video/mp4')
  })

  it('MP4가 아니거나 잘린 파일은 건드리지 않는다', async () => {
    for (const src of [enc('\x1a\x45\xdf\xa3 webm data here'), join(ftyp, u32(9999), enc('moov'), xyz), enc('abc'), new Uint8Array()]) {
      expect(await clean(src)).toEqual(src)
    }
  })

  it('크기를 64비트로 적은 mdat 뒤의 moov도 찾는다', async () => {
    const big = join(u32(1), enc('mdat'), u32(0), u32(20), enc('data'))
    expect(str(await clean(join(ftyp, big, box('moov', box('udta', xyz)))))).not.toContain('37.55')
  })
})

describe('videoType', () => {
  it('저장소가 받는 형식은 그대로 쓴다', () => {
    expect(videoType({ type: 'video/mp4', name: 'a.mp4' })).toBe('video/mp4')
    expect(videoType({ type: 'video/quicktime', name: 'a.MOV' })).toBe('video/quicktime')
    expect(videoType({ type: 'video/webm;codecs=vp9', name: 'a.webm' })).toBe('video/webm')
  })
  it('m4v와 형식을 모르는 파일은 이름을 보고 맞춘다', () => {
    expect(videoType({ type: 'video/x-m4v', name: 'a.m4v' })).toBe('video/mp4')
    expect(videoType({ type: '', name: 'IMG_1.MOV' })).toBe('video/quicktime')
    expect(videoType({ type: '', name: 'clip' })).toBeNull()
  })
  it('받지 않는 형식은 null', () => {
    expect(videoType({ type: 'video/3gpp', name: 'a.3gp' })).toBeNull()
    expect(videoType({ type: 'video/x-matroska', name: 'a.mkv' })).toBeNull()
  })
})
