// 웹 푸시 구독 (서버 예약 발송은 Supabase pg_cron + push-dispatch 함수가 담당)
import { supabase } from './supabase'

// iPadOS 사파리는 맥과 같은 이름을 보내므로 터치 지원으로 구분한다
export const isIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true

export function pushSupport(): { ok: boolean; reason: string } {
  if (!('serviceWorker' in navigator)) return { ok: false, reason: '이 브라우저는 알림을 지원하지 않아요' }
  if (!('PushManager' in window) || !('Notification' in window)) {
    return {
      ok: false,
      reason: isIOS()
        ? '아이폰·아이패드는 공유 › 홈 화면에 추가한 뒤 그 앱에서 켤 수 있어요 (iOS 16.4 이상)'
        : '이 브라우저는 알림을 지원하지 않아요',
    }
  }
  if (Notification.permission === 'denied') return { ok: false, reason: '알림 권한이 차단됨 · 브라우저 설정에서 허용해 주세요' }
  return { ok: true, reason: '' }
}

export async function registerSW() {
  if (!('serviceWorker' in navigator)) return null
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  } catch {
    return null
  }
}

function b64ToU8(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

export async function currentSubscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null
  const reg = await navigator.serviceWorker.getRegistration('/')
  return reg ? reg.pushManager.getSubscription() : null
}

async function saveSubscription(sub: PushSubscription) {
  const j = sub.toJSON()
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint,
    p_p256dh: j.keys?.p256dh ?? '',
    p_auth: j.keys?.auth ?? '',
    p_ua: navigator.userAgent,
  })
  if (error) throw new Error('알림 구독을 저장하지 못했어요')
}

// 계정을 지우고 다시 시작하거나 다른 계정으로 바꾸면 브라우저 구독은 남고 서버 기록만 사라진다.
// 그럴 때 지금 계정으로 다시 저장한다. 돌려주는 값: 이 계정이 이 기기에서 알림을 받는지
export async function syncPush(): Promise<boolean> {
  const sub = await currentSubscription()
  if (!sub || Notification.permission !== 'granted') return false
  const { data, error } = await supabase.from('push_subscriptions').select('endpoint').eq('endpoint', sub.endpoint).maybeSingle()
  if (error || data) return true
  // 다른 기기에서 '연결 끊기'를 한 로그인은 한 시간쯤 더 살아 있다. 그동안 다시 등록하지 않는다
  if ((await supabase.auth.getUser()).error) return false
  await saveSubscription(sub)
  return true
}

// 다른 기기 연결을 끊을 때: 이 기기 것을 뺀 구독을 지워 끊은 기기에 알림이 가지 않게 한다
export async function dropOtherPushes(uid: string) {
  const sub = await currentSubscription()
  const mine = supabase.from('push_subscriptions').delete().eq('user_id', uid)
  const { error } = await (sub ? mine.neq('endpoint', sub.endpoint) : mine)
  if (error) throw error
}

export async function enablePush() {
  const sup = pushSupport()
  if (!sup.ok) throw new Error(sup.reason)
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('알림 권한이 허용되지 않았어요')
  const reg = (await registerSW()) ?? (await navigator.serviceWorker.ready)
  const { data: key, error } = await supabase.rpc('get_vapid_public_key')
  if (error || !key) throw new Error('알림 서버 키를 받지 못했어요 — 잠시 후 다시 시도해 주세요')
  let sub = await reg.pushManager.getSubscription()
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) })
  }
  await saveSubscription(sub)
  return sub
}

// 계정 연결이 끊긴 기기: 서버 기록은 지울 수 없으니 브라우저 구독을 없앤다 (다음 발송 때 서버가 정리한다)
export function leavePush() {
  currentSubscription()
    .then((s) => s?.unsubscribe())
    .catch(() => undefined)
}

export async function disablePush() {
  const sub = await currentSubscription()
  if (!sub) return
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe().catch(() => undefined)
}
