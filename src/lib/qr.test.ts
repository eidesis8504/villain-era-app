import { describe, expect, it } from 'vitest'
import { isTransferLink, labelPrintHtml, parseScan } from './qr'

describe('isTransferLink', () => {
  it('분양 코드가 붙은 분양 받기 주소', () => {
    expect(isTransferLink('/transfer', '?code=ABCD2345')).toBe(true)
    expect(isTransferLink('/transfer/', '?x=1&code=abcd2345')).toBe(true)
  })
  it('코드가 없거나 다른 주소면 아니다', () => {
    expect(isTransferLink('/transfer', '')).toBe(false)
    expect(isTransferLink('/transfer', '?code=ABC')).toBe(false)
    expect(isTransferLink('/animals', '?code=ABCD2345')).toBe(false)
  })
})

describe('parseScan', () => {
  const O = 'https://villain-era-app.netlify.app'
  it('개체 라벨과 분양 QR', () => {
    expect(parseScan(`${O}/a/VE-7K2Q9X4M1B`)).toEqual({ kind: 'animal', code: 'VE-7K2Q9X4M1B' })
    expect(parseScan('ve-7k2q9x4m1b')).toEqual({ kind: 'animal', code: 'VE-7K2Q9X4M1B' })
    expect(parseScan(`${O}/transfer?code=abcd2345`)).toEqual({ kind: 'transfer', code: 'ABCD2345' })
  })
  it('분양 이력서 QR', () => {
    expect(parseScan(`${O}/r/ABCDEFGHJKLMNPQR`)).toEqual({ kind: 'resume', token: 'ABCDEFGHJKLMNPQR' })
    expect(parseScan(`${O}/r/ABCDEFGHJKLMNPQRS`)).toBeNull()
  })
  it('제품 QR은 있는 제품만', () => {
    expect(parseScan(`${O}/p/signature`)).toEqual({ kind: 'product', slug: 'signature' })
    expect(parseScan(`${O}/p/Signature?from=box`)).toEqual({ kind: 'product', slug: 'signature' })
    expect(parseScan('https://example.com/p/abc')).toBeNull()
  })
  it('다른 QR이면 없음', () => expect(parseScan('https://example.com/')).toBeNull())
})

describe('labelPrintHtml', () => {
  it('종이와 그림이 모두 50 × 30 mm', () => {
    const h = labelPrintHtml('VE-1', 'data:x')
    expect(h).toContain('@page{size:50mm 30mm;margin:0}')
    expect(h).toContain('width:50mm;height:30mm')
  })
})
