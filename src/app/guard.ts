// 뒤로 가기(안드로이드 버튼·화면 밀기·브라우저)를 열려 있는 창이나 쓰던 글이 먼저 받게 한다.
// 라우터는 막는 곳을 하나만 지원하므로 Root에 GuardHost를 한 번 두고, 가장 나중에 열린 것이 먼저 받는다.
import { useCallback, useEffect, useEffectEvent, useRef } from 'react'
import { useBlocker } from 'react-router'

type Action = 'POP' | 'PUSH' | 'REPLACE'
type Guard = { blocks: (a: Action) => boolean; onBlock: (go: () => void, stay: () => void) => void }
const guards: Guard[] = []

export function useGuard(blocks: Guard['blocks'], onBlock: Guard['onBlock']) {
  const b = useEffectEvent(blocks)
  const o = useEffectEvent(onBlock)
  useEffect(() => {
    const g: Guard = { blocks: (a) => b(a), onBlock: (go, stay) => o(go, stay) }
    guards.push(g)
    return () => {
      guards.splice(guards.indexOf(g), 1)
    }
  }, [])
}

// 알림(화면 위 배너·기기 알림)을 눌렀을 때: 창에 쓰던 내용이 있으면 옮겨 가지 않고 그 창이 먼저 묻는다
export const holds: (() => boolean)[] = []
export const sheetHolds = () => holds.at(-1)?.() ?? false

export function GuardHost() {
  const caught = useRef<Guard | null>(null)
  const blocker = useBlocker(
    useCallback(({ historyAction }: { historyAction: string }) => {
      // 맨 위에 열린 창이 막지 않는 이동이면, 그 아래에서 쓰던 화면에 묻는다
      const g = guards.findLast((x) => x.blocks(historyAction as Action))
      if (!g) return false
      caught.current = g
      return true
    }, []),
  )
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    const g = caught.current
    caught.current = null
    if (g) g.onBlock(blocker.proceed, blocker.reset)
  }, [blocker])
  return null
}
