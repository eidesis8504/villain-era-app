import { afterEach, describe, expect, it, vi } from 'vitest'
import { dropOtherPushes, isIOS, syncPush } from './push'

const db = vi.hoisted(() => ({ row: null as unknown, userError: null as unknown, rpc: vi.fn(), neq: vi.fn(), deleted: vi.fn() }))
vi.mock('./supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.row, error: null }) }) }),
      delete: () => ({
        eq: (_: string, uid: string) => {
          db.deleted(uid)
          return Object.assign(Promise.resolve({ error: null }), {
            neq: async (_c: string, e: string) => {
              db.neq(e)
              return { error: null }
            },
          })
        },
      }),
    }),
    auth: { getUser: async () => ({ error: db.userError }) },
    rpc: db.rpc,
  },
}))

const browser = (sub: unknown, permission = 'granted') => {
  vi.stubGlobal('navigator', { userAgent: 'test', serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) } })
  vi.stubGlobal('Notification', { permission })
  vi.stubGlobal('window', { PushManager: class {}, Notification: {} })
}
const sub = { endpoint: 'https://push.example/1', toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }) }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  db.row = null
  db.userError = null
  db.rpc.mockResolvedValue({ error: null })
})
db.rpc.mockResolvedValue({ error: null })

describe('isIOS', () => {
  const ua = (userAgent: string, maxTouchPoints: number) => vi.stubGlobal('navigator', { userAgent, maxTouchPoints })
  it('아이패드 사파리(맥과 같은 이름 + 터치)도 iOS로 본다', () => {
    ua('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15', 5)
    expect(isIOS()).toBe(true)
    ua('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15', 0)
    expect(isIOS()).toBe(false)
    ua('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)
    expect(isIOS()).toBe(true)
  })
})

describe('syncPush (브라우저 구독을 지금 계정에 맞추기)', () => {
  it('구독이 없거나 권한이 없으면 꺼짐', async () => {
    browser(null)
    expect(await syncPush()).toBe(false)
    browser(sub, 'default')
    expect(await syncPush()).toBe(false)
    expect(db.rpc).not.toHaveBeenCalled()
  })
  it('서버에 있으면 다시 저장하지 않는다', async () => {
    browser(sub)
    db.row = { endpoint: sub.endpoint }
    expect(await syncPush()).toBe(true)
    expect(db.rpc).not.toHaveBeenCalled()
  })
  it('계정이 바뀌어 서버에 없으면 지금 계정으로 저장한다', async () => {
    browser(sub)
    expect(await syncPush()).toBe(true)
    expect(db.rpc).toHaveBeenCalledWith('save_push_subscription', expect.objectContaining({ p_endpoint: sub.endpoint }))
  })
  it('연결이 끊긴 로그인이면 저장하지 않는다', async () => {
    browser(sub)
    db.userError = new Error('session_not_found')
    expect(await syncPush()).toBe(false)
    expect(db.rpc).not.toHaveBeenCalled()
  })
})

describe('dropOtherPushes (다른 기기 알림 끄기)', () => {
  it('이 기기의 구독만 남긴다', async () => {
    browser(sub)
    await dropOtherPushes('u1')
    expect(db.deleted).toHaveBeenCalledWith('u1')
    expect(db.neq).toHaveBeenCalledWith(sub.endpoint)
  })
  it('이 기기에 구독이 없으면 모두 지운다', async () => {
    browser(null)
    await dropOtherPushes('u1')
    expect(db.deleted).toHaveBeenCalledWith('u1')
    expect(db.neq).not.toHaveBeenCalled()
  })
})
