import { useRef, useState } from 'react'
import { Sheet } from '../ui/kit'
import { useGuard } from './guard'

// 쓰던 내용이 있을 때 화면을 떠나려 하면 묻는다. 저장한 뒤에는 allow()를 부르고 이동한다
export function useLeaveGuard(dirty: boolean) {
  const allowed = useRef(false)
  const [ask, setAsk] = useState<{ go: () => void; stay: () => void } | null>(null)
  useGuard(
    () => dirty && !allowed.current,
    (go, stay) => setAsk({ go, stay }),
  )
  const stay = () => {
    ask?.stay()
    setAsk(null)
  }
  return {
    allow: () => {
      allowed.current = true
    },
    sheet: ask && (
      <Sheet title="쓰던 내용이 사라져요" onClose={stay}>
        <div className="hint">저장하지 않고 이 화면을 나가면 쓴 글과 고른 사진을 되돌릴 수 없어요.</div>
        <div className="btn-row">
          <button type="button" className="btn btn-outline" data-test="leave-stay" onClick={stay}>
            계속 쓰기
          </button>
          <button
            type="button"
            className="btn btn-danger on"
            data-test="leave-go"
            onClick={() => {
              setAsk(null)
              ask.go()
            }}
          >
            나가기
          </button>
        </div>
      </Sheet>
    ),
  }
}
