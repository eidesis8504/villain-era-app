// 새 버전이 올라가면 예전 화면 파일은 서버에서 사라진다.
// 서버에 닿으면 한 번 새로고침해 새 버전으로 이어 가고, 닿지 않거나 방금 새로고침했으면 false를 돌려 안내 화면을 보여 준다.
const KEY = 've-reload-at'
const AGAIN_MS = 20_000

export async function reloadForNewVersion(): Promise<boolean> {
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < AGAIN_MS) return false
    const res = await fetch('/index.html', { cache: 'no-store' })
    if (!res.ok) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    return false
  }
  window.location.reload()
  return true
}

// 필요할 때 불러오는 화면을 감싼다
export const withReload =
  <T,>(load: () => Promise<T>) =>
  () =>
    load().catch(async (e: unknown) => {
      if (await reloadForNewVersion()) return new Promise<T>(() => undefined)
      throw e
    })
