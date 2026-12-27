// 홈의 공지 줄: 한 번 열어 본 공지는 다시 띄우지 않는다 (이 기기에만 기억한다)
const KEY = 've-notice-seen'

export function noticeSeen(id: number | string): boolean {
  try {
    return localStorage.getItem(KEY) === String(id)
  } catch {
    return false
  }
}

export function seeNotice(id: number | string) {
  try {
    localStorage.setItem(KEY, String(id))
  } catch {
    /* 저장 불가 */
  }
}
