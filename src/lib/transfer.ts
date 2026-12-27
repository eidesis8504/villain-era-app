type Code = { claimed_at: string | null; canceled_at: string | null; expires_at: string }

// 아직 받지도 취소하지도 않은 분양 코드. 쓸 수 있는 것을 먼저 고르고, 기한이 지났으면 expired
export function openTransfer<T extends Code>(sent: T[], now = Date.now()): { t: T; expired: boolean } | null {
  const open = sent.filter((t) => !t.claimed_at && !t.canceled_at)
  const live = open.find((t) => Date.parse(t.expires_at) >= now)
  return live ? { t: live, expired: false } : open[0] ? { t: open[0], expired: true } : null
}
