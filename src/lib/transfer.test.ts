import { describe, expect, it } from 'vitest'
import { openTransfer } from './transfer'

const NOW = Date.parse('2026-12-27T12:00:00Z')
const t = (o: Partial<Parameters<typeof openTransfer>[0][number]>) => ({ claimed_at: null, canceled_at: null, expires_at: '2027-01-20T00:00:00Z', ...o })

describe('openTransfer', () => {
  it('받지도 취소하지도 않은 코드가 열린 코드', () => {
    const open = t({})
    expect(openTransfer([t({ canceled_at: '2026-12-26T00:00:00Z' }), open], NOW)).toEqual({ t: open, expired: false })
  })
  it('기한이 지난 코드는 만료로 표시', () => {
    expect(openTransfer([t({ expires_at: '2026-12-27T11:59:59Z' })], NOW)?.expired).toBe(true)
  })
  it('쓸 수 있는 코드가 있으면 만료된 코드보다 먼저', () => {
    const live = t({})
    expect(openTransfer([t({ expires_at: '2026-12-01T00:00:00Z' }), live], NOW)?.t).toBe(live)
  })
  it('받은 코드와 취소한 코드뿐이면 없음', () => {
    expect(openTransfer([t({ claimed_at: '2026-12-20T00:00:00Z' }), t({ canceled_at: '2026-12-20T00:00:00Z' })], NOW)).toBeNull()
  })
})
