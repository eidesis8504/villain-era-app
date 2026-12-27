import { useSyncExternalStore } from 'react'
import { today } from '../lib/date'

// 앱을 켜 둔 채 자정이 지나거나 다음 날 다시 열어도 화면이 새 날짜로 다시 계산되게 한다
function subscribe(cb: () => void) {
  const t = window.setInterval(cb, 60_000)
  document.addEventListener('visibilitychange', cb)
  return () => {
    window.clearInterval(t)
    document.removeEventListener('visibilitychange', cb)
  }
}

export const useToday = () => useSyncExternalStore(subscribe, today, today)
