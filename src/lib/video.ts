// 동영상 형식 확인과 촬영 위치 지우기
// 동영상은 다시 그릴 수 없어 원본을 올린다. 파일 크기와 순서는 그대로 두고 위치가 적힌 칸의 내용만 덮어쓴다.

const TYPES = ['video/mp4', 'video/quicktime', 'video/webm']
const BY_EXT: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }

// 저장소가 받는 형식으로 바꿔 준다. 받지 않는 형식이면 null
export function videoType(file: { type: string; name: string }): string | null {
  const t = file.type.split(';')[0].trim().toLowerCase()
  if (t === 'video/x-m4v') return 'video/mp4'
  if (t) return TYPES.includes(t) ? t : null
  return BY_EXT[file.name.split('.').pop()!.toLowerCase()] ?? null
}

const tag = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4))

// MP4·MOV는 [크기 4바이트][이름 4바이트][내용] 상자가 이어진 모양이다. 상자가 깨져 있으면 null
function boxAt(b: Uint8Array, at: number, room: number) {
  if (at + 8 > b.length) return null
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let size = v.getUint32(at)
  let head = 8
  if (size === 0) size = room
  else if (size === 1) {
    if (at + 16 > b.length) return null
    size = v.getUint32(at + 8) * 2 ** 32 + v.getUint32(at + 12)
    head = 16
  }
  return size < head || size > room ? null : { type: tag(b, at + 4), start: at, body: at + head, end: at + size }
}

function boxes(b: Uint8Array, from: number, to: number) {
  const out: NonNullable<ReturnType<typeof boxAt>>[] = []
  for (let at = from; at + 8 <= to; ) {
    const x = boxAt(b, at, to - at)
    if (!x) break
    out.push(x)
    at = x.end
  }
  return out
}

// 위치가 적히는 칸: 안드로이드·QuickTime의 ©xyz, 3GPP의 loci, 편집 프로그램의 XMP
const HIDE = ['\u00a9xyz', 'loci', 'XMP_']
const XMP_UUID = 'be7acfcb97a942e89c71999491e3afac'
const INSIDE = ['moov', 'trak', 'udta', 'ilst']
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')

function blank(b: Uint8Array, from: number, to: number) {
  for (const x of boxes(b, from, to)) {
    if (HIDE.includes(x.type) || (x.type === 'uuid' && hex(b.subarray(x.body, x.body + 16)) === XMP_UUID)) {
      // 빈 자리(free)로 바꾸면 모든 재생기가 건너뛴다
      b.set([0x66, 0x72, 0x65, 0x65], x.start + 4)
      b.fill(0, x.body, x.end)
    } else if (INSIDE.includes(x.type)) blank(b, x.body, x.end)
    else if (x.type === 'meta') {
      // MP4의 meta에는 앞에 4바이트가 더 있고 QuickTime에는 없다
      const body = tag(b, x.body + 4) === 'hdlr' ? x.body : x.body + 4
      blankKeyed(b, body, x.end)
      blank(b, body, x.end)
    }
  }
}

// 아이폰: keys에 이름(com.apple.quicktime.location.ISO6709 등), ilst에 같은 순서 번호로 값이 있다
function blankKeyed(b: Uint8Array, from: number, to: number) {
  const list = boxes(b, from, to)
  const keys = list.find((x) => x.type === 'keys')
  const ilst = list.find((x) => x.type === 'ilst')
  if (!keys || !ilst) return
  const names = boxes(b, keys.body + 8, keys.end).map((k) => new TextDecoder().decode(b.subarray(k.body, k.end)))
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (const item of boxes(b, ilst.body, ilst.end)) {
    if (!/location|gps/i.test(names[v.getUint32(item.start + 4) - 1] ?? '')) continue
    for (const d of boxes(b, item.body, item.end)) if (d.type === 'data') b.fill(0x20, Math.min(d.body + 8, d.end), d.end)
  }
}

// 촬영 위치를 지운 같은 크기의 파일. 영상 내용(mdat)은 읽지 않고 그대로 잇는다
export async function withoutLocation(file: Blob, type: string): Promise<Blob> {
  const parts: BlobPart[] = []
  let kept = 0
  for (let at = 0; at + 8 <= file.size; ) {
    const x = boxAt(new Uint8Array(await file.slice(at, at + 16).arrayBuffer()), 0, file.size - at)
    if (!x) break
    if (['moov', 'meta', 'udta', 'uuid'].includes(x.type)) {
      const b = new Uint8Array(await file.slice(at, at + x.end).arrayBuffer())
      blank(b, 0, b.length)
      parts.push(file.slice(kept, at), b)
      kept = at + x.end
    }
    at += x.end
  }
  return new Blob([...parts, file.slice(kept)], { type })
}
