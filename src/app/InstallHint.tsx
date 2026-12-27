// 홈 상단 안내: 아이폰 사파리에서 '홈 화면에 추가'를 권한다.
// 홈 화면 앱은 사파리와 저장소가 따로라, 기록이 이미 있으면 연결 코드로 옮기는 순서를 안내한다.
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { currentEnv } from '../lib/env'
import { DeviceLinkSheet } from '../pages/DeviceLinkSheets'
import { Sheet } from '../ui/kit'

const KEY = 've-install-hint-until'
const SNOOZE_MS = 3 * 864e5

function hidden() {
  try {
    return Number(localStorage.getItem(KEY) ?? 0) > Date.now()
  } catch {
    return false
  }
}

export function InstallHint({ hasRecords }: { hasRecords: boolean }) {
  const [closed, setClosed] = useState(hidden)
  const [linkOpen, setLinkOpen] = useState(false)
  const [open, setOpen] = useState(false)
  if (closed || !currentEnv().iosSafari) return null
  const close = () => {
    try {
      localStorage.setItem(KEY, String(Date.now() + SNOOZE_MS))
    } catch {
      /* 저장 불가 */
    }
    setClosed(true)
  }
  return (
    <>
      <button type="button" className="notice" data-test="install-hint" onClick={() => setOpen(true)}>
        <b>기록 지키기</b>
        <span className="grow ellipsis">홈 화면에 추가하면 기록이 더 안전해요</span>
        <ChevronRight size={18} className="chev" />
      </button>
      {open && (
        <Sheet title="홈 화면에 추가하기" onClose={() => setOpen(false)}>
          <div className="hint" style={{ fontSize: 15 }}>
            아이폰 사파리는 오래 쓰지 않으면 기록을 지울 수 있어요. 홈 화면 앱은 사파리와 기록이 따로라{' '}
            {hasRecords ? '연결 코드로 옮겨 주세요.' : '아직 기록이 없는 지금 옮기면 좋아요.'}
          </div>
          <ol className="steps">
            <li>사파리 아래쪽 공유 버튼(□↑)을 눌러요</li>
            <li>‘홈 화면에 추가’를 눌러요</li>
            {hasRecords ? (
              <>
                <li>홈 화면 앱에서 ‘이미 쓰던 기록이 있어요’를 눌러요</li>
                <li>여기서 받은 코드를 적어요</li>
              </>
            ) : (
              <li>홈 화면에 생긴 아이콘으로 열어요</li>
            )}
          </ol>
          {hasRecords && (
            <button type="button" data-test="install-hint-link" className="btn btn-primary" onClick={() => setLinkOpen(true)}>
              연결 코드 받기
            </button>
          )}
          <button type="button" className="btn btn-plain" onClick={close}>
            3일 뒤에 다시 보기
          </button>
        </Sheet>
      )}
      {linkOpen && <DeviceLinkSheet onClose={() => setLinkOpen(false)} />}
    </>
  )
}
